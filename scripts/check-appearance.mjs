// This helper is deliberately not called by the release tests. Generate a
// candidate outside the project and inspect each difference before approval.
import {chromium} from "playwright";
import {serve} from "../tests/serve-build.mjs";
import {appearance} from "../tests/visual-contract.mjs";
let {origin,server}=await serve(process.argv[2] || 'dist');
const browser=await chromium.launch({channel:"chrome",headless:true});
try {
const data={};
for (const width of [320,390,768,1440]) {
  for(const lang of ['zh','en']) {
    const page=await browser.newPage({viewport:{width,height:width===320?568:900},isMobile:width<500,hasTouch:width<500,reducedMotion:"reduce",serviceWorkers:"block"});
    await page.addInitScript(lang=>{localStorage.setItem('trace-archive-locale-v1',lang);localStorage.setItem('trace-archive-passport-seen-v1','yes');},lang);
    await page.route("**/*",r=>{
      const url=new URL(r.request().url());
      if (url.origin!==origin)return r.abort();
      if (url.pathname.startsWith('/api/')) return r.fulfill({json:{records:[],items:[],traces:[],events:[],found:false,ids:[]}});
      return r.continue();
    });
    await page.goto(origin);
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.locator('.period-image-primary img').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    data[width+'-'+lang]=await appearance(page);

    await page.close();
  }
}
console.log(JSON.stringify(data,null,2));
} finally {await browser.close();server.close()}
