use sha2::{Digest, Sha256};
use std::{fs, io::Write, path::Path, time::Duration};
use tauri_plugin_updater::Update;

const LIMIT: usize = 512 * 1024 * 1024;
const DOWNLOAD_PREFIX: &str = "https://github.com/CatWhiteKo/whikol-agent/releases/download/";

async fn limited_body(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    if response.content_length().is_some_and(|length| length > limit as u64) {
        return Err("更新包超过下载大小限制".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        // 不信任 Content-Length：无长度或分块传输也必须在追加之前逐块检查。
        if chunk.len() > limit - bytes.len() { return Err("更新包超过下载大小限制".into()); }
        bytes.try_reserve(chunk.len()).map_err(|_| "更新包下载内存不足")?;
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() { return Err("更新包为空".into()); }
    Ok(bytes)
}

pub async fn download_full(update: &Update) -> Result<Vec<u8>, String> {
    // 清单中的下载地址尚未认证，不能借完整包回退访问任意地址；保持与差分源相同的边界。
    if !update.download_url.as_str().starts_with(DOWNLOAD_PREFIX) {
        return Err("更新包必须来自本项目的 GitHub Release".into());
    }
    let mut client = reqwest::Client::builder().https_only(true)
        .timeout(Duration::from_secs(120))
        .user_agent(concat!("Whikol-Agent/", env!("CARGO_PKG_VERSION")));
    if update.no_proxy { client = client.no_proxy(); }
    else if let Some(proxy) = &update.proxy {
        client = client.proxy(reqwest::Proxy::all(proxy.as_str()).map_err(|error| error.to_string())?);
    }
    let mut headers = update.headers.clone();
    if !headers.contains_key(reqwest::header::ACCEPT) {
        headers.insert(reqwest::header::ACCEPT, reqwest::header::HeaderValue::from_static("application/octet-stream"));
    }
    let response = client.build().map_err(|error| error.to_string())?
        .get(update.download_url.clone()).headers(headers).send().await
        .map_err(|error| error.to_string())?.error_for_status().map_err(|error| error.to_string())?;
    let bytes = limited_body(response, LIMIT).await?;
    // 大小/时间限制不能替代原插件的公钥和目标版本校验；缓存前与安装时仍分别验签。
    update.verify(&bytes).map_err(|error| error.to_string())?;
    Ok(bytes)
}
fn take<'a>(data: &mut &'a [u8], n: usize) -> Option<&'a [u8]> {
    let (part, rest) = data.split_at_checked(n)?;
    *data = rest;
    Some(part)
}
fn integer(data: &mut &[u8]) -> Option<usize> {
    Some(u32::from_le_bytes(take(data, 4)?.try_into().ok()?) as usize)
}
fn reconstruct(base: &[u8], mut patch: &[u8]) -> Option<Vec<u8>> {
    if take(&mut patch, 4)? != b"WHD1" { return None; }
    let size = integer(&mut patch)?;
    if size == 0 || size > LIMIT { return None; }
    let mut output = Vec::new();
    while !patch.is_empty() {
        let tag = take(&mut patch, 1)?[0];
        let n = integer(&mut patch)?;
        if n == 0 || n > size - output.len() { return None; }
        let block = match tag {
            0 => {
                let start = integer(&mut patch)?;
                base.get(start..start.checked_add(n)?)?
            }
            1 => take(&mut patch, n)?,
            _ => return None,
        };
        output.extend_from_slice(block);
    }
    (output.len() == size).then_some(output)
}

pub async fn download(update: &Update, cached: &Path) -> Option<Vec<u8>> {
    let platform = update.raw_json["platforms"].as_object()?.values()
        .find(|entry| entry["url"].as_str() == Some(update.download_url.as_str()))?;
    let delta = &platform["delta"];
    if delta["from"].as_str()? != update.current_version { return None; }
    let size = usize::try_from(delta["size"].as_u64()?).ok()?;
    let url = update.download_url.as_str();
    if size > LIMIT || !url.starts_with(DOWNLOAD_PREFIX) { return None; }
    if fs::metadata(cached).ok()?.len() > LIMIT as u64 { return None; }
    let base = fs::read(cached).ok()?;
    if format!("{:x}", Sha256::digest(&base)) != delta["base_sha256"].as_str()? { return None; }
    let mut response = reqwest::Client::builder().https_only(true).timeout(Duration::from_secs(120))
        .build().ok()?.get(format!("{url}.whd")).send().await.ok()?.error_for_status().ok()?;
    let mut patch = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if chunk.len() > size - patch.len() { return None; }
        patch.extend_from_slice(&chunk);
    }
    if patch.len() != size { return None; }
    let bytes = reconstruct(&base, &patch)?;
    // 只有通过内置公钥与目标版本校验的完整安装包，才可进入缓存和安装器。
    update.verify(&bytes).ok()?;
    Some(bytes)
}

pub fn cache(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if bytes.len() > LIMIT { return Ok(()); }
    let dir = file.parent().unwrap();
    fs::create_dir_all(dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(file)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    #[test]
    fn full_download_limits_declared_and_chunked_bodies_before_install() {
        use std::{io::{Read, Write}, net::TcpListener, thread};
        // 单元测试不经过宿主 run()，须安装与正式入口相同的 TLS provider。
        let _ = rustls::crypto::ring::default_provider().install_default();
        for (wire, limit, expected) in [
            ("HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\nabc", 3, Some(b"abc".to_vec())),
            ("HTTP/1.1 200 OK\r\nContent-Length: 9\r\nConnection: close\r\n\r\n123456789", 3, None),
            ("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n2\r\nab\r\n2\r\ncd\r\n0\r\n\r\n", 3, None),
            ("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", 3, None),
        ] {
            // 仅本机短响应验证真实 reqwest 分块处理，不访问发布服务或启动安装器。
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let server = thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = [0; 4096];
                let _ = stream.read(&mut request).unwrap();
                stream.write_all(wire.as_bytes()).unwrap();
            });
            let result = tauri::async_runtime::block_on(async {
                let response = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap()
                    .get(format!("http://{address}")).send().await.unwrap();
                limited_body(response, limit).await
            });
            server.join().unwrap();
            match expected {
                Some(bytes) => assert_eq!(result.unwrap(), bytes),
                None => assert!(result.is_err()),
            }
        }
    }
    #[test]
    fn release_encoder_and_client_reconstruct_exact_bytes() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let script = root.join(".github/scripts/update-delta.ts");
        let fixture = r#"import {pathToFileURL} from 'node:url';
          const {makeDelta} = await import(pathToFileURL(process.argv[1]));
          const old = Buffer.alloc(262144, 65);
          const next = Buffer.concat([old, Buffer.from('new trailer')]);
          process.stdout.write(makeDelta(old,next));"#;
        // 只有测试端加载 TypeScript 发行编码器；客户端与生产边车不依赖 tsx。
        let result = Command::new("node").current_dir(root).args(["--import","tsx","--input-type=module","-e",fixture]).arg(script).output().unwrap();
        assert!(result.status.success());
        let base = vec![65;262144];
        let mut expected = base.clone();
        expected.extend_from_slice(b"new trailer");
        assert!(result.stdout.len() < expected.len() / 2);
        assert_eq!(reconstruct(&base, &result.stdout).unwrap(), expected);
        assert!(reconstruct(&base, &result.stdout[..result.stdout.len()-1]).is_none());
        assert!(reconstruct(&[], &result.stdout).is_none());
    }
}
