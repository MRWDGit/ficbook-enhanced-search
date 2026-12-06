globalThis.ficbookExport = (() => {
  const escape = value => String(value).replace(/[&<>"']/g, char =>
    ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);

  function sections(work) {
    return [
      [work.author && "Автор — " + work.author, work.category, work.rating, work.status].filter(Boolean).join(" · "),
      work.volume && "Объём — " + work.volume,
      work.pairings && "Пейринги и персонажи — " + work.pairings,
      work.description
    ].filter(Boolean);
  }

  function text(works) {
    return works.map(work => [work.title, ...sections(work), work.url].join("\n")).join("\n\n");
  }

  function html(works, title) {
    const cards = works.map(work => {
      const name = escape(work.title);
      const link = /^https:\/\/ficbook\.net\/readfic\/[\w-]+\/?$/.test(work.url)
        ? '<a href="' + escape(work.url) + '">' + name + '</a>' : name;
      return "<li><h2>" + link + "</h2>" +
        sections(work).map(line => "<p>" + escape(line) + "</p>").join("") + "</li>";
    }).join("\n");
    return '<!doctype html><html lang="ru"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + escape(title) + '</title><style>' +
      ':root{color-scheme:light dark}body{max-width:56rem;margin:2rem auto;padding:0 1.25rem;font:1rem/1.55 system-ui}' +
      'li{padding:.8rem 0;border-top:1px solid #8885;overflow-wrap:anywhere}h2{margin:0 0 .4rem;font-size:1.2rem}' +
      'p{margin:.3rem 0;white-space:pre-wrap}</style><body><h1>' + escape(title) +
      '</h1><p>Работ в выборке — ' + works.length + '</p><ol>' + cards + '</ol></body></html>';
  }

  return {text, html};
})();
