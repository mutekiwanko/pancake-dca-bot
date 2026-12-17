// 記事の見出し（h2・h3）から目次を作る。広い画面では右に固定、スマホでは本文の上にたたんで表示。
(function () {
  var body = document.getElementById('post-body');
  var toc = document.getElementById('toc');
  var layout = document.getElementById('article-layout');
  if (!body || !toc || !layout) return;

  var skip = /この連載の記事/; // おまけの見出しは目次に入れない
  var heads = Array.prototype.filter.call(body.querySelectorAll('h2, h3'), function (h) {
    return !skip.test(h.textContent) && !h.closest('.pager');
  });
  if (heads.length < 3) return;

  var details = document.createElement('details');
  details.open = !window.matchMedia('(max-width: 1000px)').matches;
  details.innerHTML = '<summary>目次</summary>';
  var list = document.createElement('ol');
  var links = heads.map(function (h, i) {
    if (!h.id) h.id = 'toc-' + i;
    var li = document.createElement('li');
    li.className = 'toc-' + h.tagName.toLowerCase();
    var a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent;
    li.appendChild(a);
    list.appendChild(li);
    return a;
  });
  details.appendChild(list);
  toc.appendChild(details);
  toc.hidden = false;
  layout.classList.add('has-toc');

  // いま読んでいる見出しを強調する
  var ticking = false;
  function update() {
    ticking = false;
    var current = 0;
    heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < 120) current = i; });
    links.forEach(function (a, i) { a.classList.toggle('active', i === current); });
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
})();
