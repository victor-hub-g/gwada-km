// Exécuter avec Node.js et Playwright (voir le README).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const mime = {html:'text/html; charset=utf-8', js:'text/javascript', json:'application/json',
  webmanifest:'application/manifest+json', woff2:'font/woff2', png:'image/png',
  ico:'image/x-icon', webp:'image/webp'};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = url.pathname.substring(1) || 'index.html';
  const type = mime[file.split('.').pop()];
  const src = path.join(root, file);
  if (!/^(fonts\/)?[\w-]+\.\w+$/.test(file) || !type || !fs.existsSync(src)) {
    res.writeHead(404).end();
    return;
  }
  let body = fs.readFileSync(src);
  // Instrumenter uniquement le premier onglet du serveur de test.
  if (file === 'index.html' && url.search === '?moteur') {
    body = body.toString().replace('/* chargement du réseau (une fois',
      'window.testKm={get S(){return S},get G(){return G},get PL(){return PL},get R(){return R},stopFromPlace,compute,update,drawStops,proText,proRow,kmF,drawAlts,selectLeg(key){choiceKey=key}};\n$&');
  }
  res.writeHead(200, {'Content-Type':type, 'Cache-Control':'no-store'}).end(body);
});

async function engine(page, url) {
  await page.goto(url + '?moteur');
  await page.waitForFunction(() => window.testKm?.PL?.length && testKm.G);
  return page.evaluate(() => {
    const {S,G,PL,stopFromPlace,compute} = testKm;
    const {proText,proRow,kmF} = testKm;
    S.fm = 'pro';
    S.tkm = '0,60';
    const component = p => G.COMP[G.EA[p.e]];
    const island = component(PL.find(p => p.n === 'Deshaies' && p.k === 0));
    const places = PL.filter(p => p.k === 0 && component(p) === island).map(stopFromPlace);
    let pairs = 0, prices = 0;
    function comparePrices(stops,n) {
      const card = document.getElementById('chooseRoute');
      const saved = {fuel:S.fuel,reps:S.reps,rt:S.rt};
      S.stops = stops;
      S.rt = true;
      S.reps = String(1+n%5);
      S.fuel = ['sp','go','el'][n%3];
      const r = compute();
      for (const leg of r.legs.filter(g => g.AL)) {
        testKm.selectLeg(leg.key);
        card.open = true;
        testKm.drawAlts(r);
        const shown = card.querySelectorAll('.altCost');
        if (shown.length !== leg.AL.length) throw Error('Variante manquante');
        for (const [i,id] of leg.AL.ids.entries()) {
          const option = compute({[leg.key]:id});
          const price = option.cost.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2});
          if (price+' €' !== shown[i].textContent) throw Error('Montant de variante incohérent');
          prices++;
        }
      }
      card.open = false;
      Object.assign(S,saved);
    }
    function check(stops) {
      const title = stops.map(s => s.n).join(' → ');
      function run(list,rt,fastestBack) {
        S.stops = list;
        S.rt = rt;
        let r = compute();
        // Retour choisi à part : le plus rapide de son sens, sans lien avec l'aller.
        if (fastestBack) r = compute(Object.fromEntries(r.legs.filter(g => g.ret).map(g => [g.key,'v0'])));
        if (!r.ok || r.ferry || r.loose) throw Error(title + ' : tracé invalide');
        for (const g of r.legs) {
          for (const [e,start,end] of g.pc) {
            if (G.EO[e] && end < start) throw Error(title + ' : sens unique ' + e);
          }
        }
        return r;
      }
      const back = stops.slice().reverse();
      const a = run(stops,false), b = run(back,false);
      function near(key,x,y) {
        if (!(Math.abs(x-y) < 1e-6)) throw Error(title + ' ' + key + ' : ' + x + ' / ' + y);
      }
      // Un retour choisi « le plus rapide » vaut le trajet simple inverse.
      for (const [r,out,ret] of [[run(stops,true,true),a,b],[run(back,true,true),b,a]]) {
        for (const k of ['total','cost','dur','lit']) near(k,r[k],a[k]+b[k]);
        for (const k of ['DP','DM']) {
          near(k,r[k],out[k]);
          near(k+'R',r[k+'R'],ret[k]);
        }
      }
      // Par défaut, le retour suit la route de l'aller, dans son propre sens.
      for (const [r,out] of [[run(stops,true),a],[run(back,true),b]]) {
        const go = r.legs.filter(g => !g.ret), ret = r.legs.filter(g => g.ret);
        for (const k of ['km','DP','DM']) near(k,r[k],out[k]);
        near('total',r.total,r.km+r.kmR);
        near('lit',r.lit,r.legs.reduce((s,g) => s+g.lit,0));
        near('cost',r.cost,r.lit*r.price);
        near('dur',r.dur,r.legs.reduce((s,g) => s+g.t,0));
        near('DPR',r.DPR,ret.reduce((s,g) => s+g.dp,0));
        if (!ret.every(g => g.auto && g.ai === g.O.def)) throw Error(title + ' : retour non automatique');
        if (Math.abs(r.kmR-r.km) > Math.max(2,.08*r.km)) throw Error(title + ' : retour par une autre route ' + r.km + ' / ' + r.kmR);
        const used = new Map();
        let shared = 0, opposite = 0;
        for (const g of go) for (const [e,s,t] of g.pc) used.set(e,(used.get(e)||0)+Math.abs(t-s)*G.EL[e]);
        for (const g of ret) for (const [e,s,t] of g.pc) {
          const l = Math.abs(t-s)*G.EL[e];
          if (used.has(e)) shared += Math.min(l,used.get(e));
          else if (G.EO[e]) opposite += l;
        }
        // Hors sens uniques (autre chaussée, rues de bourg), le retour reprend les tronçons de l'aller.
        if (r.kmR*1000-shared-opposite > Math.max(2500,.05*r.kmR*1000)) throw Error(title + ' : retour hors de la route de l’aller');
        const billed = Math.round(r.total*10)/10;
        near('distance facturée',kmF(r),billed);
        near('tarif appliqué',r.frais,Math.round(billed*60)/100);
        const value = billed.toFixed(1).replace('.',',');
        if (proRow(r).split('\t')[3] !== value || !proText(r).includes('Distance totale : '+value+' km'))
          throw Error('Distance différente sur le récapitulatif et la ligne de tableur');
        near('étapes',r.legs.length,2*(stops.length-1));
      }
    }
    for (let i=0; i<places.length; i++) {
      for (const b of places.slice(i+1)) {
        check([places[i],b]);
        comparePrices([places[i],b],pairs);
        pairs++;
      }
    }
    const route = ['Deshaies','Le Gosier','Le Moule'].map(n => places.find(p => p.n === n));
    for (const fuel of ['sp','go','el']) {
      S.fuel = fuel;
      check(route);
    }
    // Une variante d'aller ne doit pas changer le retour. Les deux sens
    // conservent leurs propres passages quand on inverse les lieux.
    const {drawStops,update} = testKm;
    S.fuel = 'sp';
    S.stops = [route[0],places.find(p => p.n === 'Pointe-à-Pitre')];
    S.rt = true;
    drawStops();
    update();
    const [out,back] = testKm.R.legs;
    if (!out.AL || out.AL.length < 2) throw Error('Aucune variante pour le test');
    // Le retour suit l'aller tant qu'il n'a pas été choisi à part ; choisi, il ne bouge plus.
    const changed = compute({[out.key]:out.O.ids[1]});
    if (Math.abs(changed.legs[1].l-changed.legs[0].l) > Math.max(2000,.08*changed.legs[0].l))
      throw Error('Le retour ne suit pas la variante d’aller');
    const fixed = compute({[back.key]:'v0'}), moved = compute({[out.key]:out.O.ids[1],[back.key]:'v0'});
    if (moved.legs[1].oid !== 'v0' || moved.legs[1].l !== fixed.legs[1].l)
      throw Error('Changer l’aller modifie un retour choisi');
    const pts = [0.25,0.62].map(f => {
      const [x,y] = out.pts[Math.floor(f*out.pts.length)];
      return {x,y};
    });
    S.cu = {[out.key]:pts,[back.key]:pts.slice().reverse()};
    S.av = {[out.key]:'c',[back.key]:'cr'};
    update();
    const before = testKm.R;
    for (let i=0; i<2; i++) {
      document.getElementById('swap').click();
      const after = testKm.R;
      if (!after.legs.every(g => g.cu && S.cu[g.key]?.length === 2) ||
          Math.abs(after.total-before.total)>1e-6 || Math.abs(after.cost-before.cost)>1e-6)
        throw Error('Perte de passages quand on inverse le trajet');
    }
    S.stops = [route[0],places.find(p => p.n === 'Basse-Terre')];
    S.rt = false;
    S.reps = '1';
    const normal = compute();
    S.ovr = '1';
    if (Math.abs(compute().cost - normal.cost/normal.km)>1e-6)
      throw Error('Le relief doit être proportionnel au kilométrage du compteur');
    S.rt = true;
    S.ovrR = '2,5';
    S.reps = '3';
    if (compute().total !== 10.5) throw Error('Distance de retour saisie ignorée');
    S.ovrR = '';
    if (compute().total !== 6) throw Error('Retour par défaut incorrect');
    return {bourgs:places.length,pairs,prices};
  });
}

async function smoke(browser,url,errors) {
  const context = await browser.newContext({locale:'fr-FR', viewport:{width:390,height:844},
    isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const p = await context.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await p.reload();
  await p.waitForFunction(() => document.getElementById('rnote').textContent.includes('Choisis un départ'));
  if (await p.isVisible('#onbok')) await p.click('#onbok');
  const choose = async (i,name) => {
    await p.fill('#st'+i,name);
    await p.press('#st'+i,'Enter');
  };
  await choose(0,'Le Gosier');
  await choose(1,'Le Moule');
  const total = async () => [await p.textContent('#km'),await p.textContent('#cost')];
  await p.check('#rt');
  const round = await total();
  assert.match(round[0],/^\d/);
  assert.match(round[1],/€/);
  // Inverser garde la même route : même total, puis retour à l'état de départ.
  await p.click('#swap');
  assert.deepEqual(await total(),round);
  await p.click('#swap');
  assert.deepEqual(await total(),round);
  await p.click('#chooseRoute summary');
  await p.click('[data-way=back]');
  const another = p.locator('#alts [data-a="1"]');
  const expected = await another.locator('.altCost').textContent();
  await another.click();
  assert.equal(await p.textContent('#cost'), expected);
  await p.click('[data-way=out]');
  assert.equal(await p.getAttribute('#alts .on','data-a'),'0');
  await p.press('#alts .on','ArrowDown');
  await p.click('[data-way=back]');
  assert.equal(await p.getAttribute('#alts .on','data-a'),'1');
  await p.click('#chooseRoute summary');
  await p.check('#dt');
  await p.click('#monthly');
  assert.equal(await p.evaluate(() => document.activeElement.id),'jpm');
  await p.fill('#jpm','15');
  await p.fill('#reps','2');
  const monthly = await p.textContent('#budget');
  await p.click('#favQuick');
  await p.fill('#favn','Trajet de test');
  await p.click('#favs');
  await p.fill('#favn','Trajet de test');
  await p.click('#favs');
  assert.equal(await p.textContent('#favs'),'Remplacer');
  await p.click('#tcl');
  await p.fill('#jpm','22');
  await p.fill('#reps','1');
  await p.click('#clr');
  await p.click('#favQuick');
  await p.click('[data-fl="0"]');
  assert.equal(await p.textContent('#budget'),monthly);
  assert.equal(await p.inputValue('#jpm'),'15');
  assert.equal(await p.inputValue('#reps'),'2');
  await p.fill('#reps','1');
  await p.uncheck('#dt');
  await p.click('#fine>summary');
  await p.fill('#ovr','20');
  await p.fill('#ovrR','25,5');
  assert.equal(await p.textContent('#km'),'45,5');
  await p.click('#swap');
  assert.equal(await p.inputValue('#ovr'),'25,5');
  assert.equal(await p.inputValue('#ovrR'),'20');
  await choose(1,'Deshaies');
  assert.equal(await p.inputValue('#ovrR'),'');
  assert.equal(await p.inputValue('#ovr'),'');
  await p.fill('#price','-2');
  assert.equal(await p.textContent('#cost'),'—');
  assert.equal(await p.isDisabled('#copy'),true);
  await p.fill('#price','1,80');
  await p.fill('#occ','4');
  await p.fill('#load','140');
  await p.click('#rzv');
  assert.equal(await p.inputValue('#occ'),'1');
  assert.equal(await p.inputValue('#load'),'');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  await p.focus('#hgo');
  assert.equal(await p.getAttribute('[data-fuel=sp]','aria-pressed'),'true');
  await p.click('[data-fuel=el]');
  await p.click('#plaf [data-e=hp]');
  assert.equal((await p.textContent('#elo')).trim(),'HP');
  await p.click('#plaf [data-e=hc]');
  assert.equal((await p.textContent('#elo')).trim(),'HC');
  await p.click('#clr');
  await choose(0,'Pointe-à-Pitre');
  await choose(1,'Grand-Bourg');
  assert.equal(await p.textContent('#cost'),'—');
  assert.equal(await p.isDisabled('#copy'),true);
  assert.match(await p.textContent('#basis'),/Traversée/);
  await p.click('#add');
  await choose(1,'Le Gosier');
  assert.match(await p.textContent('#cost'),/€/);
  assert.match(await p.textContent('#rk'),/portions routières/);
  await context.close();
  console.log('Mobile hors connexion, Le Gosier ↔ Le Moule',round);
}

(async () => {
  let browser;
  try {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const p = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const result = await engine(p,url);
    assert.ok(result.pairs >= 325);
    assert.ok(result.prices > 0);
    console.log('Allers-retours validés',result);
    await p.close();
    await smoke(browser,url,errors);
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
})().catch(err => {console.error(err); process.exitCode = 1});
