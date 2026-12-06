(() => {
  const path = location.pathname.replace(/\/$/, "");
  const list = ficbookLists[path];
  if (!list) return;

  function findHeading(root) {
    return [...root.querySelectorAll("h1,h2,h3,[role='heading']")]
      .find(node => list.heading.test(node.textContent.trim()));
  }
  const heading = findHeading(document);
  const container = document.querySelector("main,[role='main']") ?? document.body;
  if (!heading && list.key !== "read") return;

  function mountPanel(panel) {
    if (heading) (heading.closest("header") ?? heading).after(panel);
    else container.prepend(panel);
  }

  const clean = text => text.replace(/\s+/g, " ").trim();
  const normalize = text => clean(text).toLocaleLowerCase("ru").replace(/ё/g, "е");
  const aiTags = {
    coauthor: "Соавторство с ИИ",
    edited: "Отредактировано ИИ",
    generated: "Сгенерировано ИИ"
  };

  function excludesAI(work, mode) {
    if (!mode) return false;
    const excluded = mode === "all" ? Object.values(aiTags) : [aiTags[mode]].filter(Boolean);
    const normalized = excluded.map(normalize);
    return (work.tags ?? []).some(tag => normalized.includes(normalize(tag)));
  }

  function urlFor(page) {
    const url = new URL(path, location.origin);
    if (page > 1) url.searchParams.set("p", page);
    return url;
  }
  function linksIn(root) {
    return [...root.querySelectorAll("a[href]")].flatMap(link => {
      const href = link.getAttribute("href");
      if (!URL.canParse(href, location.origin)) return [];
      const url = new URL(href, location.origin);
      return url.origin === location.origin ? [{link, url}] : [];
    });
  }
  function pageCount(doc) {
    return Math.max(1, ...linksIn(doc).filter(({url}) => url.pathname.replace(/\/$/, "") === path)
      .map(({url}) => Number(url.searchParams.get("p")))
      .filter(page => Number.isSafeInteger(page) && page > 0));
  }
  const categories = ["Джен", "Гет", "Слэш", "Фемслэш", "Смешанная", "Другие виды отношений", "Другое", "Статья"];
  const ratings = ["G", "PG-13", "R", "NC-17", "NC-21"];
  const statuses = ["Завершён", "В процессе", "Заморожен"];
  const labels = {
    author: /^Автор(?:ы|\(ы\))?\s*:/i,
    pairings: /^(?:П[еэ]йринги?(?:\s*[/и]\s*персонажи)?|Персонажи)\s*:/i,
    description: /^(?:Краткое описание|Описание)\s*:/i,
    tags: /^(?:Метки|Теги)\s*:/i,
    fandom: /^Ф[аеэ]ндом(?:ы|\(ы\))?\s*:/i,
    size: /^Размер\s*:/i,
    updated: /^(?:Дата (?:последнего )?обновления|Последнее обновление|Обновлено|Обновл[её]н[аы]?)\s*:/i
  };
  const workPath = /^\/readfic\/([\w-]+)\/?$/;

  function field(card, pattern) {
    // The smallest matching element holds either the label or the entire field.
    const nodes = [...card.querySelectorAll("b,strong,span,div,dt,p,li")].reverse();
    const node = nodes.find(candidate => pattern.test(clean(candidate.textContent)));
    if (!node) return null;
    if (node.tagName === "DT" && node.nextElementSibling?.tagName === "DD") return node.nextElementSibling;
    let row = node;
    while (pattern.test(clean(row.textContent)) &&
           !clean(row.textContent).replace(pattern, "").trim() &&
           row.parentElement && row.parentElement !== card) row = row.parentElement;
    return row;
  }

  function fieldText(card, pattern) {
    return clean(field(card, pattern)?.textContent ?? "").replace(pattern, "").trim();
  }

  function readDescription(card) {
    const block = card.querySelector(".fanfic-description, .fanfic-thumb-description, .fic-description, [itemprop='description']")
      ?? field(card, labels.description);
    if (!block) return "";
    const copy = block.cloneNode(true);
    for (const lineBreak of copy.querySelectorAll("br")) lineBreak.replaceWith("\n");
    return copy.textContent.trim().replace(labels.description, "").trim();
  }

  function readPage(doc) {
    const rows = new Map();
    for (const {link, url} of linksIn(doc)) {
      const match = url.pathname.match(workPath);
      const title = clean(link.textContent);
      if (!match || !title || link.closest("nav,footer") || rows.has(match[1])) continue;
      let card = link.parentElement;
      let work;
      while (card && card !== doc.body) {
        const hasOtherWork = linksIn(card).some(({url: other}) => {
          const id = other.pathname.match(workPath)?.[1];
          return id && id !== match[1];
        });
        if (hasOtherWork) break;
        const size = field(card, labels.size);
        const fandom = field(card, labels.fandom);
        const badges = [...card.querySelectorAll("span,div,a,button,small")].map(node =>
          normalize(node.textContent).replace(/[‑–—]/g, "-"));
        const category = categories.find(value => badges.includes(normalize(value))) ?? null;
        const rating = ratings.find(value => badges.includes(normalize(value))) ?? null;
        const status = statuses.find(value => badges.includes(normalize(value))) ?? null;
        if (size || fandom || (category && rating && status)) {
          const fandomLinks = fandom ? [...fandom.querySelectorAll("a")].map(a => clean(a.textContent)).filter(Boolean) : [];
          const fandoms = fandomLinks.length ? fandomLinks
            : clean(fandom?.textContent ?? "").replace(labels.fandom, "").trim().split(/,\s*/).filter(Boolean);
          const volume = clean(size?.textContent ?? "").replace(labels.size, "").trim();
          const updated = field(card, labels.updated);
          const date = clean(updated?.textContent ?? "").replace(labels.updated, "").trim();
          work = {
            title, url: url.origin + url.pathname, fandoms, volume, category, rating, status,
            pages: numberBefore(volume, "страниц"), words: numberBefore(volume, "слов"),
            characters: numberBefore(volume, "(?:знак|символ)"),
            author: fieldText(card, labels.author) || work?.author || "",
            pairings: fieldText(card, labels.pairings) || work?.pairings || "",
            description: readDescription(card) || work?.description || "",
            tags: readTags(field(card, labels.tags)),
            likes: readLikes(card),
            date, updated: readDate(updated?.querySelector("time[datetime]")?.dateTime ?? date)
          };
          if (category && rating && status && size && fandom && work.updated !== null && work.likes !== null && work.description) break;
        }
        card = card.parentElement;
      }
      if (work) rows.set(match[1], work);
    }
    return rows;
  }

  function readTags(row) {
    if (!row) return [];
    const links = [...row.querySelectorAll("a")];
    const elements = links.length ? links : [...row.querySelectorAll(".tag, .badge, [data-tag-id]")];
    const values = elements.length ? elements.map(node => node.textContent)
      : row.textContent.trim().replace(labels.tags, "").split(/[,;\n]/);
    const tags = values.map(value => clean(value).replace(/\s*18\+$/, "").trim()).filter(Boolean);
    return [...new Set(tags)];
  }


  function readLikes(card) {
    const markers = card.querySelectorAll(
      '[data-likes-count], [data-like-count], [class*="thumbs-up"], [class*="thumb-up"], ' +
      'use[href*="thumb"], use[xlink\\:href*="thumb"], [data-icon*="thumb"], ' +
      '[title], [aria-label], [data-bs-original-title], [data-original-title]'
    );
    const attributes = ["title", "aria-label", "data-bs-original-title", "data-original-title"];
    const likeLabel = /(?:^|[\s:])(?:лайк(?:ов|а|и)?|нравится|понравилось)(?:$|[\s:])/i;
    const countFrom = text => {
      const match = clean(text ?? "").match(/^\+?(\d+(?: \d{3})*)$/);
      const value = match ? Number(match[1].replace(/ /g, "")) : NaN;
      return Number.isSafeInteger(value) ? value : null;
    };
    for (const marker of markers) {
      const count = countFrom(marker.getAttribute("data-likes-count") ?? marker.getAttribute("data-like-count"));
      if (count !== null) return count;
      const label = attributes.map(attribute => clean(marker.getAttribute(attribute) ?? ""))
        .find(value => likeLabel.test(value));
      const icon = ["class", "href", "xlink:href", "data-icon"]
        .some(attribute => /thumbs?-up/i.test(marker.getAttribute(attribute) ?? ""));
      if (!label && !icon) continue;
      if (label) {
        const countInLabel = countFrom(label.replace(likeLabel, " "));
        if (countInLabel !== null) return countInLabel;
      }
      let element = marker;
      for (let depth = 0; element && element !== card && depth < 5; depth++, element = element.parentElement) {
        const visibleCount = countFrom(element.textContent);
        if (visibleCount !== null) return visibleCount;
        if (clean(element.textContent)) break;
      }
    }
    return null;
  }


  function readDate(value) {
    const local = value.match(/(?:^|\s)(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
    const named = normalize(value).match(/^(\d{1,2}) (января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря) (\d{4})(?: г\.)?(?:[,\s]+(\d{1,2}):(\d{2}))?/);
    const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    if (local || named) {
      const [, day, month, year, hours = 0, minutes = 0] = local ?? named;
      return Date.UTC(Number(year), named ? months.indexOf(month) : Number(month) - 1,
        Number(day), Number(hours), Number(minutes));
    }
    const iso = /^\d{4}-\d{2}-\d{2}/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(iso) ? iso : null;
  }

  function numberBefore(text, unit) {
    const match = text.match(new RegExp("(\\d+(?: \\d{3})*) " + unit, "i"));
    return match ? Number(match[1].replace(/ /g, "")) : null;
  }

  const panel = document.createElement("section");
  panel.id = "ficbook-likes-search";
  const headingColor = getComputedStyle(heading ?? container).color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (headingColor) {
    const [, red, green, blue] = headingColor.map(Number);
    panel.style.colorScheme = .2126 * red + .7152 * green + .0722 * blue > 140 ? "dark" : "light";
  }
  panel.innerHTML = `<div class="fl-header">
    <strong>${list.title}</strong>
    <div class="fl-actions">
      <button type="button" data-action="scan">Собрать все страницы</button>
      <button type="button" data-action="cancel" hidden>Остановить</button>
    </div>
    <span class="fl-muted" role="status"></span>
  </div>
  <div class="fl-filters" data-filters hidden>
    <label class="fl-wide">Название<input type="search" data-title placeholder="${list.placeholder}"></label>
    <label class="fl-wide">Фандом<select data-fandom><option value="">Все фандомы</option></select></label>
    <label class="fl-pairing-field">Пейринг<select data-pairing disabled><option value="">Сначала выберите фандом</option></select></label>
    <div class="fl-tag-field">
      <label for="fl-tag-search">Метки</label>
      <div class="fl-tag-picker">
        <input type="hidden" data-tag value="[]">
        <div class="fl-tag-chips" data-tag-chips></div>
        <div class="fl-tag-entry">
          <input id="fl-tag-search" type="search" data-tag-search placeholder="Выберите метки" autocomplete="off">
          <button type="button" data-tag-toggle aria-label="Открыть список меток" aria-expanded="false" aria-controls="fl-tag-options"><span aria-hidden="true" class="fl-chevron"></span></button>
        </div>
        <div id="fl-tag-options" class="fl-tag-options" hidden></div>
      </div>
    </div>
    <label>Рейтинг<select data-rating></select></label>
    <label>Категория<select data-category></select></label>
    <label>Статус<select data-status></select></label>
    <label class="fl-wide">Использование ИИ<select data-ai>
      <option value="">Не учитывать</option>
      <option value="coauthor">Исключить соавторство с ИИ</option>
      <option value="edited">Исключить отредактированные ИИ</option>
      <option value="generated">Исключить сгенерированные ИИ</option>
      <option value="all">Исключить все работы с ИИ-метками</option>
    </select></label>
    <div class="fl-volume-fields" role="group" aria-label="Объём работы">
    <label>Объём в<select data-unit><option value="pages">страницах</option><option value="words">словах</option><option value="characters">знаках</option></select></label>
    <label>От<input type="number" min="0" step="1" data-min></label>
    <label>До<input type="number" min="0" step="1" data-max></label>
    </div>
  </div>
  <div data-results hidden>
    <div class="fl-results-bar">
      <span class="fl-muted" data-count aria-live="polite"></span>
      <label>Сортировка<select data-sort>
        <option value="">${list.order}</option>
        <option value="title:1">Название (А–Я)</option><option value="title:-1">Название (Я–А)</option>
        <option value="pages:-1">Страницы (больше → меньше)</option><option value="pages:1">Страницы (меньше → больше)</option>
        <option value="characters:-1">Знаки (больше → меньше)</option><option value="characters:1">Знаки (меньше → больше)</option>
        <option value="words:-1">Слова (больше → меньше)</option><option value="words:1">Слова (меньше → больше)</option>
        <option value="likes:-1">Лайки (больше → меньше)</option><option value="likes:1">Лайки (меньше → больше)</option>
        <option value="updated:-1">Обновление (сначала новые)</option><option value="updated:1">Обновление (сначала старые)</option>
      </select></label>
      <details class="fl-export">
        <summary data-export-label>Экспорт</summary>
        <div class="fl-export-actions">
          <button type="button" data-export="copy">Скопировать текст</button>
          <button type="button" data-export="txt">Скачать TXT</button>
          <button type="button" data-export="html">Скачать HTML</button>
        </div>
      </details>
    </div>
    <p class="fl-muted" data-export-status role="status"></p>
    <p class="fl-muted" data-coverage hidden></p>
    <ul></ul>
  </div>`;

  mountPanel(panel);
  const get = selector => panel.querySelector(selector);
  const scan = get('[data-action="scan"]');
  const cancel = get('[data-action="cancel"]');
  const status = get('[role="status"]');
  const fandom = get("[data-fandom]");
  const pairing = get("[data-pairing]");
  let works = [];
  let selection = [];
  let active;
  let pending;
  let resumeAt = 0;
  const requestIntervalMs = 3000;
  const defaultCooldownMs = 60000;

  cancel.onclick = () => active?.abort();

  function showResults(found) {
    works = [...found.values()];
    updateFandoms();
    updatePairings();
    updateTagOptions();
    get("[data-filters]").hidden = false;
    get("[data-results]").hidden = false;
    render();
  }

  function retryTime(header) {
    if (header && /^\d+$/.test(header.trim())) return Date.now() + Number(header) * 1000;
    const date = Date.parse(header ?? "");
    return Number.isFinite(date) ? date : Date.now() + defaultCooldownMs;
  }

  function showCooldown(state) {
    const seconds = Math.ceil((resumeAt - Date.now()) / 1000);
    scan.disabled = seconds > 0;
    status.textContent = `Фикбук ограничил частоту запросов (429) на странице ${state.page}. Собрано работ: ${state.found.size}. ` +
      (seconds > 0 ? `Продолжить можно через ${seconds} с.` : "Можно продолжить сбор.");
    if (seconds > 0) setTimeout(() => showCooldown(state), 1000);
  }

  scan.onclick = async () => {
    if (active || Date.now() < resumeAt) return;
    const controller = new AbortController();
    active = controller;
    scan.disabled = true;
    cancel.hidden = false;
    const state = pending ?? {page: 1, pages: 1, expected: null, found: new Map()};
    pending = state;
    let rateLimited = false;
    try {
      while (state.page <= state.pages) {
        controller.signal.throwIfAborted();
        const page = state.page;
        status.textContent = page === 1 ? "Открываю первую страницу…" : `Страница ${page} из ${state.pages}…`;
        const response = await fetch(urlFor(page), {
          credentials: "same-origin", redirect: "error", signal: controller.signal
        });
        if (response.status === 429) {
          resumeAt = Math.max(Date.now() + requestIntervalMs, retryTime(response.headers.get("Retry-After")));
          rateLimited = true;
          return;
        }
        if (!response.ok) throw new Error(`Страница ${page} вернула HTTP ${response.status}.`);
        const template = document.createElement("template");
        template.innerHTML = await response.text();
        const parsed = template.content;
        const title = findHeading(parsed);
        if (!title && list.key !== "read") throw new Error("Фикбук вернул другую страницу. Проверь, что ты вошёл в аккаунт.");
        if (page === 1) {
          const count = clean(title?.textContent ?? "").match(/\(([\d ]+)\)/);
          state.expected = count ? Number(count[1].replace(/ /g, "")) : null;
        }
        state.pages = Math.max(state.pages, pageCount(parsed));
        const entries = readPage(parsed);
        if (!entries.size && !(page === 1 && state.expected === 0)) {
          throw new Error(`На странице ${page} не удалось распознать карточки.`);
        }
        if (page === 1 && state.pages === 1 && entries.size) {
          state.pages = Math.max(state.pages, Math.ceil((state.expected ?? 0) / entries.size));
        }
        for (const [id, work] of entries) if (!state.found.has(id)) state.found.set(id, work);
        state.page++;
        if (state.page <= state.pages) await new Promise(resolve => setTimeout(resolve, requestIntervalMs));
      }
      showResults(state.found);
      pending = undefined;
      status.textContent = state.expected !== null && state.expected !== works.length
        ? `Распознано ${works.length} из ${state.expected} работ.`
        : `Собрано работ: ${works.length}. Страниц: ${state.pages}.`;
      try {
        await sessionMessage("save-results", {entries: [...state.found], expected: state.expected});
      } catch (error) {
        console.warn(error);
        status.textContent += " Список доступен до перезагрузки страницы.";
      }

    } catch (error) {
      status.textContent = controller.signal.aborted ? "Сбор остановлен."
        : `Сбор прерван. ${error.message}`;
    } finally {
      active = undefined;
      cancel.hidden = true;
      scan.textContent = pending ? `Продолжить со страницы ${pending.page}` : "Обновить список";
      if (pending?.found.size) showResults(pending.found);
      if (rateLimited) showCooldown(state);
      else scan.disabled = false;
    }
  };
  let availableTags = [];

  function selectedTags() {
    const value = get("[data-tag]").value;
    if (!value) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter(tag => typeof tag === "string");
    } catch {
      // Earlier versions saved one tag as plain text.
    }
    return [value];
  }

  function matchesSelectedTags(work, selected) {
    const tags = new Set((work.tags ?? []).map(normalize));
    return selected.every(tag => tags.has(normalize(tag)));
  }

  function updateTagOptions() {
    const tags = new Map();
    for (const work of works) {
      const unique = new Map((work.tags ?? []).map(tag => [normalize(tag), tag]));
      for (const [key, tag] of unique) {
        const entry = tags.get(key);
        if (entry) entry.count++;
        else tags.set(key, {tag, count: 1});
      }
    }
    availableTags = [...tags.values()].sort((a, b) => collator.compare(a.tag, b.tag));
    renderTagPicker();
  }

  function setSelectedTags(tags) {
    get("[data-tag]").value = JSON.stringify(tags);
    renderTagPicker();
    applyFilters();
  }

  function renderTagPicker() {
    const selected = selectedTags();
    const keys = new Set(selected.map(normalize));
    get("[data-tag-chips]").replaceChildren(...selected.map(tag => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = tag + " ×";
      chip.setAttribute("aria-label", "Убрать метку " + tag);
      chip.addEventListener("click", () => {
        setSelectedTags(selectedTags().filter(value => normalize(value) !== normalize(tag)));
        get("[data-tag-search]").focus();
      });
      return chip;
    }));

    const query = normalize(get("[data-tag-search]").value);
    const options = availableTags.filter(({tag}) => !keys.has(normalize(tag)) && normalize(tag).includes(query));
    const buttons = options.map(({tag, count}) => {
      const button = document.createElement("button");
      button.type = "button";
      const name = document.createElement("span");
      name.textContent = tag;
      const number = document.createElement("small");
      number.textContent = count.toLocaleString("ru");
      button.append(name, number);
      button.addEventListener("click", () => {
        get("[data-tag-search]").value = "";
        setSelectedTags([...selectedTags(), tag]);
        get("[data-tag-search]").focus();
      });
      return button;
    });
    const dropdown = get("#fl-tag-options");
    if (!buttons.length) {
      const empty = document.createElement("p");
      empty.textContent = "Нет подходящих меток";
      dropdown.replaceChildren(empty);
    } else dropdown.replaceChildren(...buttons);
  }

  function setTagDropdown(open) {
    const dropdown = get("#fl-tag-options");
    dropdown.hidden = !open;
    get("[data-tag-toggle]").setAttribute("aria-expanded", String(open));
    if (open) renderTagPicker();
  }

  const tagPicker = get(".fl-tag-picker");
  const tagSearch = get("[data-tag-search]");
  tagSearch.addEventListener("focus", () => setTagDropdown(true));
  tagSearch.addEventListener("click", () => setTagDropdown(true));
  tagSearch.addEventListener("input", event => {
    event.stopPropagation();
    setTagDropdown(true);
  });
  get("[data-tag-toggle]").addEventListener("click", () => {
    setTagDropdown(get("#fl-tag-options").hidden);
  });
  tagPicker.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      tagSearch.focus();
      setTagDropdown(false);
    }
    if (event.key === "ArrowDown" && event.target === tagSearch && !get("#fl-tag-options").hidden) {
      event.preventDefault();
      get("#fl-tag-options button")?.focus();
    }
    if (event.key === "Enter" && event.target === tagSearch && !get("#fl-tag-options").hidden) {
      event.preventDefault();
      get("#fl-tag-options button")?.click();
    }
  });
  document.addEventListener("pointerdown", event => {
    if (!tagPicker.contains(event.target)) setTagDropdown(false);
  });
  tagPicker.addEventListener("focusout", event => {
    if (event.relatedTarget && !tagPicker.contains(event.relatedTarget)) setTagDropdown(false);
  });

  function updateFandoms() {
    const selected = fandom.value;
    const counts = new Map();
    for (const work of works) {
      for (const name of new Set(work.fandoms)) counts.set(name, (counts.get(name) || 0) + 1);
    }
    fandom.replaceChildren(new Option("Все фандомы", ""));
    for (const name of [...counts.keys()].sort((a, b) => a.localeCompare(b, "ru"))) {
      fandom.add(new Option(`${name} (${counts.get(name)})`, name));
    }
    if (counts.has(selected)) fandom.value = selected;
  }
  function workPairings(work) {
    return (work.pairings ?? "").split(/[,;\n]/)
      .map(value => clean(value).replace(/\s*[/／]\s*/g, "/"))
      .filter(value => /[^/]+\/[^/]+/.test(value));
  }

  function updatePairings(selected = pairing.value) {
    const options = new Map();
    if (fandom.value) {
      for (const work of works) {
        if (!work.fandoms.includes(fandom.value)) continue;
        for (const name of workPairings(work)) options.set(normalize(name), name);
      }
    }
    const placeholder = !fandom.value ? "Сначала выберите фандом"
      : options.size ? "Все пейринги" : "Нет пейрингов";
    const sorted = [...options].sort((a, b) => collator.compare(a[1], b[1]));
    pairing.replaceChildren(new Option(placeholder, ""),
      ...sorted.map(([key, name]) => new Option(name, key)));
    pairing.disabled = !fandom.value || !options.size;
    if (options.has(selected)) pairing.value = selected;
  }


  const collator = new Intl.Collator("ru", {sensitivity: "base", numeric: true});
  const filterLists = [
    {key: "rating", values: ratings, placeholder: "Все рейтинги"},
    {key: "category", values: categories, placeholder: "Все категории"},
    {key: "status", values: statuses, placeholder: "Все статусы"}
  ];
  for (const {key, values, placeholder} of filterLists) {
    get(`[data-${key}]`).replaceChildren(new Option(placeholder, ""),
      ...values.map(value => new Option(value, value)));
  }

  async function exportSelection(format) {
    if (!selection.length) return;
    const exportStatus = get("[data-export-status]");
    const rows = selection;
    try {
      if (format === "copy") {
        await navigator.clipboard.writeText(ficbookExport.text(rows));
        exportStatus.textContent = `Скопировано работ — ${rows.length}.`;
      } else {
        const html = format === "html";
        const title = list.key === "likes" ? "Понравившиеся работы" : "Прочитанные работы";
        const data = html ? ficbookExport.html(rows, title) : ficbookExport.text(rows);
        const type = html ? "text/html" : "text/plain";
        const url = URL.createObjectURL(new Blob([data], {type: type + ";charset=utf-8"}));
        const download = document.createElement("a");
        download.href = url;
        download.download = `ficbook-${list.key}.${format}`;
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        exportStatus.textContent = `Подготовлено работ — ${rows.length}.`;
      }
      get(".fl-export").open = false;
    } catch (error) {
      console.warn(error);
      exportStatus.textContent = "Не удалось выполнить экспорт. Если копирование заблокировано, скачай TXT.";
    }
  }

  for (const button of panel.querySelectorAll("[data-export]")) {
    button.addEventListener("click", () => exportSelection(button.dataset.export));
  }

  function render() {
    const query = normalize(get('[data-title]').value);
    const chosenTags = selectedTags();
    const chosenPairing = pairing.value;
    const aiMode = get("[data-ai]").value;
    const unit = get("[data-unit]").value;
    const min = get("[data-min]").value;
    const max = get("[data-max]").value;
    const exact = filterLists.map(({key}) => [key, get(`[data-${key}]`).value]);
    const invalidRange = min !== "" && max !== "" && Number(min) > Number(max);
    const matches = invalidRange ? [] : works.filter(work =>
      normalize(work.title).includes(query) &&
      matchesSelectedTags(work, chosenTags) &&
      !excludesAI(work, aiMode) &&
      (!fandom.value || work.fandoms.includes(fandom.value)) &&
      (!chosenPairing || workPairings(work).some(name => normalize(name) === chosenPairing)) &&
      exact.every(([key, value]) => !value || work[key] === value) &&
      ((!min && !max) || (work[unit] !== null &&
        (!min || work[unit] >= Number(min)) && (!max || work[unit] <= Number(max))))
    );
    const [order, direction] = get("[data-sort]").value.split(":");
    if (order) matches.sort((a, b) => {
      if (a[order] == null) return b[order] == null ? 0 : 1;
      if (b[order] == null) return -1;
      const comparison = order === "title" ? collator.compare(a.title, b.title) : a[order] - b[order];
      return comparison * Number(direction);
    });
    selection = matches;
    get("[data-export-label]").textContent = `Экспорт · ${matches.length}`;
    get(".fl-export").hidden = matches.length === 0;
    if (!matches.length) get(".fl-export").open = false;
    get("[data-export-status]").textContent = "";
    get("[data-count]").textContent = invalidRange ? "Нижняя граница больше верхней."
      : `Найдено: ${matches.length} из ${works.length}`;
    const coverage = get("[data-coverage]");
    const coverageFields = {updated: "даты обновления", characters: "числа знаков", likes: "числа лайков"};
    const coverageField = coverageFields[order];
    const missing = coverageField ? matches.filter(work => work[order] == null).length : 0;
    coverage.hidden = missing === 0;
    coverage.textContent = `Без ${coverageField} в карточке: ${missing}. Эти работы в конце списка.`;

    get("ul").replaceChildren(...matches.map(work => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = work.url;
      link.textContent = work.title;
      const badges = document.createElement("div");
      badges.className = "fl-badges";
      const likes = work.likes == null ? "" : `Лайков: ${work.likes.toLocaleString("ru")}`;
      for (const value of [work.category, work.rating, work.status, likes].filter(Boolean)) {
        const badge = document.createElement("span");
        badge.textContent = value;
        badges.append(badge);
      }
      const details = document.createElement("small");
      details.className = "fl-muted";
      details.textContent = [...work.fandoms, work.volume, work.date && `Обновлено ${work.date}`]
        .filter(Boolean).join(" · ");
      item.append(link, badges, details);
      return item;
    }));
  }
  const savedControls = [
    '[data-title]', "[data-fandom]", "[data-rating]", "[data-category]",
    "[data-status]", "[data-unit]", "[data-min]", "[data-max]", "[data-sort]", "[data-tag]", "[data-ai]", "[data-pairing]"
  ];

  async function sessionMessage(type, value) {
    const response = await chrome.runtime.sendMessage({type, value});
    if (!response?.ok) throw new Error("Не удалось обратиться к данным вкладки.");
    return response.value;
  }

  function applyFilters() {
    render();
    const values = savedControls.map(selector => get(selector).value);
    sessionMessage("save-filters", values).catch(console.warn);
  }

  get("[data-sort]").addEventListener("change", applyFilters);
  get("[data-filters]").addEventListener("input", event => {
    if (event.target === fandom) updatePairings("");
    if (event.target !== get("[data-unit]")) applyFilters();
  });
  get("[data-unit]").addEventListener("change", () => {
    get("[data-min]").value = "";
    get("[data-max]").value = "";
    applyFilters();
  });

  async function restoreSession() {
    scan.disabled = true;
    try {
      const {results, filters} = await sessionMessage("restore");
      if (!results) return;
      showResults(new Map(results.entries));
      filters?.forEach((value, index) => {
        const selector = savedControls[index];
        if (!selector) return;
        if (selector === "[data-pairing]") updatePairings();
        const control = get(selector);
        if (control.tagName === "SELECT" && ![...control.options].some(option => option.value === value)) return;
        control.value = value;
      });
      updatePairings();
      renderTagPicker();
      render();
      scan.textContent = "Обновить список";
      status.textContent = `Восстановлено работ: ${works.length}.`;
      if (results.expected !== null && results.expected !== works.length) {
        status.textContent += ` Фикбук показывает: ${results.expected}.`;
      }
    } catch (error) {
      console.warn(error);
      status.textContent = "Не удалось восстановить список.";
    } finally {
      scan.disabled = false;
    }
  }
  restoreSession();
})();
