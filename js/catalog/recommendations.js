// Learn category preferences on this device. Store scores and recent product IDs only.
function createRecommendations(storage) {
  // The deployed trends endpoint still accepts only the original department IDs.
  // Keep new interests distinct on-device and aggregate them only for the shared API.
  const legacy = {fish:'meat', sauces:'grocery', breakfast:'grocery', pastry:'bread'};
  const remoteKey = id => legacy[id] || id;
  const now = Date.now();
  const profile = storage.get('interests', {});
  for (const entry of Object.values(profile)) {
    entry.score *= 0.5 ** (Math.max(0, now - entry.at) / (14 * 86400000));
    entry.at = now;
  }
  let collective = storage.get('categoryTrends', {});
  const endpoint = window.MAYR_DEPLOYMENT?.api + '/category-interest';
  const online = window.MAYR_DEPLOYMENT?.vps || location.origin === 'https://prostoyy17.github.io';
  let pending = {}, timer;
  if (online) {
    fetch(endpoint, {credentials:'omit', signal:AbortSignal.timeout(4500)})
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data) { collective = data; storage.set('categoryTrends', data); }
      }).catch(() => {});
  }
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!Object.keys(pending).length) return;
    const body = JSON.stringify(pending);
    pending = {};
    fetch(endpoint, {method:'POST', body, credentials:'omit', keepalive:true}).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  const recent = new Set(storage.get('recentPicks', []));
  const impressions = new Set(recent);
  // Keep each catalog selection for this document, even after browsing many products.
  const pages = new Map();
  function learn(category, weight) {
    if (!category) return;
    const score = profile[category]?.score || 0;
    profile[category] = {score: Math.min(30, score + weight), at: Date.now()};
    storage.set('interests', profile);
    if (online) {
      const key = remoteKey(category);
      pending[key] = Math.min(12, (pending[key] || 0) + weight);
      timer ??= setTimeout(flush, 15000);
    }
  }
  function pick(key, products, limit) {
    if (pages.has(key)) return pages.get(key);
    const candidates = products.map(product => ({
      product,
      score: Math.random() * (1 + Math.log1p(profile[product.cat]?.score || 0) + 0.25 * Math.min(4, Math.log1p(collective[remoteKey(product.cat)] || 0))) + (recent.has(product.id) ? 0 : 4)
    })).sort((a,b) => b.score - a.score);
    const picked = [], groups = new Map();
    // Allow variety within a single department too.
    for (let quota = 1; picked.length < Math.min(limit, candidates.length); quota++) {
      for (const item of candidates) {
        const p = item.product, group = key === 'home' ? p.cat : p.sub;
        if (item.used || (groups.get(group) || 0) >= quota) continue;
        item.used = true;
        picked.push(p);
        groups.set(group, (groups.get(group) || 0) + 1);
        impressions.delete(p.id);
        impressions.add(p.id);
        if (picked.length === limit) break;
      }
    }
    while (impressions.size > 1200) impressions.delete(impressions.values().next().value);
    storage.set('recentPicks', [...impressions].slice(-1200));
    pages.set(key, picked);
    return picked;
  }
  return {learn, pick};
}
