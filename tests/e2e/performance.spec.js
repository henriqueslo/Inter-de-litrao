// Desempenho e privacidade: fontes próprias, nada de terceiros, imagens leves e com tamanho definido.
const { test, expect, mockSupabase } = require('./fixtures');

const PAGINAS = ['/index.html', '/partida.html?id=1', '/admin.html', '/admin-elenco.html'];

for (const pagina of PAGINAS) {
  test(`${pagina}: só pede coisas ao próprio site e ao Supabase (nada de terceiros)`, async ({ page }) => {
    await mockSupabase(page);
    const externos = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:') return;
      if (u.hostname === '127.0.0.1' || u.hostname.endsWith('.supabase.co')) return;
      externos.push(r.url());
    });
    await page.goto(pagina);
    await page.waitForLoadState('networkidle');
    expect(externos, 'requisições a terceiros').toEqual([]);
  });
}

test('as fontes do site carregam do próprio site (Anton, Work Sans e Space Mono)', async ({ page }) => {
  await mockSupabase(page);
  const fontes = [];
  page.on('response', (r) => { if (/\.woff2$/.test(r.url())) fontes.push(new URL(r.url()).pathname); });
  await page.goto('/index.html');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([
    document.fonts.load('400 16px Anton'), document.fonts.load('700 16px "Work Sans"'), document.fonts.load('400 16px "Space Mono"'),
  ]));
  const carregadas = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')));
  expect(carregadas).toEqual(expect.arrayContaining(['Anton', 'Work Sans', 'Space Mono']));
  expect(fontes.every((p) => p.startsWith('/assets/fonts/'))).toBe(true);
});

test('a home usa imagens WebP leves, com largura e altura definidas (sem "pulo" ao carregar)', async ({ page }) => {
  await mockSupabase(page);
  const imagens = new Map();
  page.on('response', async (r) => {
    if (/\/assets\/.*\.(webp|jpg|png)$/.test(r.url())) {
      const corpo = await r.body().catch(() => Buffer.alloc(0));
      imagens.set(new URL(r.url()).pathname, corpo.length);
    }
  });
  await page.goto('/index.html');
  await page.locator('#kitGallery').scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');

  const tags = await page.locator('img').evaluateAll((els) => els.map((e) => ({ src: e.getAttribute('src'), w: e.getAttribute('width'), h: e.getAttribute('height') })));
  expect(tags.length).toBeGreaterThanOrEqual(4);
  for (const t of tags) {
    expect(t.src, 'imagem deve ser WebP').toMatch(/\.webp$/);
    expect(t.w && t.h, `imagem ${t.src} precisa de width e height`).toBeTruthy();
  }
  const total = [...imagens.entries()].filter(([p]) => p.endsWith('.webp')).reduce((s, [, n]) => s + n, 0);
  expect(total, 'peso total das imagens da home (bytes)').toBeLessThan(40 * 1024);
});
