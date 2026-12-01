import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Prueba de humo visual sin credenciales ni conexiones de producción.
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    for (const path of ['/', '/delivery/pedir', '/vista-previa']) {
      await page.goto('http://127.0.0.1:4173' + path, { waitUntil: 'domcontentloaded' });
      await page.locator('body').waitFor();
      if (path === '/') {
        await page.getByRole('button', { name: 'Iniciar sesión' }).waitFor({ timeout: 15000 });
      }
      const dimensions = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasMain: document.body.innerText.trim().length > 0
      }));
      assert.ok(dimensions.hasMain, 'Pantalla vacía: ' + path);
      assert.ok(dimensions.scrollWidth <= dimensions.innerWidth + 3,
        'Desbordamiento horizontal en ' + path + ' (' + viewport.width + 'px): ' +
        dimensions.scrollWidth + ' > ' + dimensions.innerWidth);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log('Pantallas públicas e inicio de sesión correctas a 390 y 1440 px.');
