import { initPage } from '../lib/app-shell.js';
import { $, clear, errorState } from '../lib/dom.js';

const ctx = await initPage({ titleKey: 'dash.title', nav: 'customer', guard: {} });
if (ctx) {
  const { profile } = ctx;
  const main = $('#main');
  if (profile.role === 'admin') location.replace('/admin');
  else {
    try {
      const mod = profile.role === 'cleaner' ? await import('../dashboard/cleaner.js') : await import('../dashboard/customer.js');
      const render = profile.role === 'cleaner' ? mod.renderCleanerDashboard : mod.renderCustomerDashboard;
      await render(main, { profile, flags: ctx.flags });
    } catch {
      clear(main); main.append(errorState({ onRetry: () => location.reload() }));
    }
  }
}
