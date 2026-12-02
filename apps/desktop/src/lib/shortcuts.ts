import { useChatStore } from '../stores/chat-store.js';

export function installAppShortcuts({ openChat, isChat }: { openChat: () => void; isChat: boolean }) {
  let focusFrame: number | undefined;
  const hasModal = () => Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([data-whikol-sidebar-drawer]), [role="alertdialog"][aria-modal="true"]'));
  const focusAfterRender = (selector: string, insideSettings = false) => {
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
    // 侧栏可能刚从关闭变为打开，等 React 提交后再聚焦，避免键盘输入落到原控件。
    focusFrame = requestAnimationFrame(() => {
      focusFrame = undefined;
      const settingsOpen = useChatStore.getState().settingsOpen;
      if (insideSettings ? !settingsOpen : settingsOpen || hasModal()) return;
      const target = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement>(selector);
      if (target && !target.disabled && !target.closest('[inert]')) target.focus();
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // 输入法确认、控件已经消费的按键和 Alt 组合均交回原控件。
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey) return;
    const state = useChatStore.getState();
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const regeneratingKey = mod && event.shiftKey && key === 'r';
    if (state.settingsOpen) {
      if (regeneratingKey) event.preventDefault();
      if (key === 'escape' && !mod && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) state.setSettingsOpen(false);
      }
      return;
    }
    // 弹层自行处理关闭、选择与表单快捷键，不能被底层聊天的停止或重生成抢走。
    if (hasModal()) {
      if (regeneratingKey) event.preventDefault();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const editor = target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
    // 文本编辑撤销优先；只有非编辑区域中的可用删除撤销才消费 Mod+Z。
    if (mod && !event.shiftKey && key === 'z') {
      if (!editor && state.deletedConversationToken && !state.conversationMutationPending) {
        event.preventDefault();
        if (!event.repeat) void state.undoDeleteConversation();
      }
      return;
    }
    if (editor && !editor.matches('[data-whikol-chat-input], [data-whikol-search]')) {
      if (regeneratingKey) event.preventDefault();
      return;
    }
    const run = (action: () => void) => {
      event.preventDefault();
      if (!event.repeat) action();
    };
    if (mod && !event.shiftKey && key === 'b') {
      run(state.toggleSidebar);
    } else if (mod && !event.shiftKey && key === 'n') {
      run(() => { openChat(); void state.createConversation(); });
    } else if (mod && event.shiftKey && key === 't') {
      run(state.toggleTheme);
    } else if (mod && !event.shiftKey && key === 'k') {
      run(() => {
        if (!state.sidebarOpen) state.toggleSidebar();
        focusAfterRender('[data-whikol-search]');
      });
    } else if (mod && !event.shiftKey && key === ',') {
      run(() => {
        // 从抽屉打开设置时先交还主区，避免设置关闭后还需穿过一层不可见的焦点边界。
        if (document.querySelector('[data-whikol-sidebar-drawer]') && state.sidebarOpen) state.toggleSidebar();
        state.setSettingsOpen(true);
        focusAfterRender('[role="dialog"][aria-labelledby="settings-title"] button', true);
      });
    } else if (!mod && !event.shiftKey && key === 'escape' && isChat) {
      // 原生下拉框需要 Escape 取消选择，只有主聊天的编辑区和普通控件使用聊天快捷键。
      if (target?.closest('select, [role="listbox"], [role="menu"]')) return;
      if (state.isStreaming) {
        const stop = document.querySelector<HTMLButtonElement>('[data-whikol-stop-generation]');
        if (stop && !stop.disabled) run(state.stopStreaming);
      } else if (document.querySelector('[data-whikol-chat-input]')) {
        run(() => focusAfterRender('[data-whikol-chat-input]'));
      }
    } else if (regeneratingKey) {
      // 禁用时仍拦住 WebView 的强制刷新默认行为，避免丢失正在编辑或生成的内容。
      event.preventDefault();
      if (event.repeat || !isChat) return;
      const message = state.messages.slice().reverse().find(item => item.role === 'assistant' && item.persisted);
      const providerId = message?.metadata?.providerId;
      const model = message?.metadata?.modelId;
      const control = Array.from(document.querySelectorAll<HTMLSelectElement>('[data-whikol-regenerate]'))
        .find(item => item.dataset.whikolRegenerate === message?.id);
      // 只重做已经保存且模型仍可用的回复，不用猜测默认模型，也不绕过界面的禁用状态。
      if (!message || !providerId || !model || !control || control.disabled || state.isStreaming || state.loadingHistory ||
        !state.engineHealthy || !state.activeConversationId || !state.providers.some(item => item.id === providerId && item.models.includes(model))) return;
      state.regenerate(message.id, providerId, model);
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
  };
}
