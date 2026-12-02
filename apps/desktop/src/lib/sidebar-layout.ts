import { useChatStore } from '../stores/chat-store.js';

export function watchSidebarLayout() {
  const desktop = window.matchMedia('(min-width: 1200px)');
  const drawer = window.matchMedia('(max-width: 799px)');
  const apply = () => {
    // 仅在首次布局和跨断点时自动调整，区间内的手动展开不能被普通缩放反复覆盖。
    const state = useChatStore.getState();
    if (state.sidebarOpen !== desktop.matches) state.toggleSidebar();
  };
  apply();
  desktop.addEventListener('change', apply);
  drawer.addEventListener('change', apply);
  return () => {
    desktop.removeEventListener('change', apply);
    drawer.removeEventListener('change', apply);
  };
}
