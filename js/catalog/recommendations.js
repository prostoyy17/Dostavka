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
  const impressions = new Set(storage.get('recentPicks', []));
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
  function shuffle(products) {
    for (let last = products.length - 1; last > 0; last--) {
      const index = Math.floor(Math.random() * (last + 1));
      [products[last], products[index]] = [products[index], products[last]];
    }
    return products;
  }

  function rotation(products, groupBy) {
    const groups = new Map();
    for (const product of products) {
      const group = product[groupBy];
      if (!groups.has(group)) {
        // Give every group a chance regardless of how many products it contains.
        const weight = groupBy === 'cat'
          ? 1 + Math.log1p(profile[group]?.score || 0) + 0.25 * Math.min(4, Math.log1p(collective[remoteKey(group)] || 0))
          : 1;
        groups.set(group, { priority: -Math.log(1 - Math.random()) / weight, fresh: new Map(), recent: new Map() });
      }
      const bucket = groups.get(group);
      const byStore = impressions.has(product.id) ? bucket.recent : bucket.fresh;
      const store = product.offers?.[0]?.[0];
      if (!byStore.has(store)) byStore.set(store, []);
      byStore.get(store).push(product);
    }

    const buckets = Array.from(groups.values()).sort((a, b) => a.priority - b.priority);
    const ordered = [], storeCounts = new Map();
    // One product per group in each round. Use unseen items before repeating.
    for (const pool of ['fresh', 'recent']) {
      let active = buckets.map(bucket => bucket[pool]).filter(stores => stores.size);
      for (const stores of active) for (const items of stores.values()) shuffle(items);
      while (active.length) {
        for (const stores of active) {
          // When a group has products from multiple stores, give the less visible store the turn.
          let chosenStore, best = Infinity;
          for (const store of stores.keys()) {
            const rank = (storeCounts.get(store) || 0) + Math.random();
            if (rank < best) { best = rank; chosenStore = store; }
          }
          const items = stores.get(chosenStore);
          ordered.push(items.pop());
          storeCounts.set(chosenStore, (storeCounts.get(chosenStore) || 0) + 1);
          if (!items.length) stores.delete(chosenStore);
        }
        active = active.filter(stores => stores.size);
      }
    }
    return ordered;
  }

  function pick(key, products, limit, groupBy = key === 'home' ? 'cat' : 'sub') {
    if (!products.length) return [];
    let page = pages.get(key);
    if (!page) {
      page = { order: rotation(products, groupBy), shown: [] };
      pages.set(key, page);
    }

    // Keep existing positions if the pool changes, for example after an order.
    const eligible = new Set(products);
    const ordered = page.order.filter(product => eligible.delete(product));
    if (eligible.size) {
      const additions = rotation(eligible, groupBy);
      ordered.push(...additions);
      page.order.push(...additions);
    }

    const shown = ordered.slice(0, limit);
    if (shown.length === page.shown.length && shown.every((product, i) => product === page.shown[i])) return page.shown;
    page.shown = shown;
    for (const product of shown.slice(-60)) {
      impressions.delete(product.id);
      impressions.add(product.id);
    }
    while (impressions.size > 1200) impressions.delete(impressions.values().next().value);
    storage.set('recentPicks', [...impressions]);
    return shown;
  }
  return {learn, pick};
}
