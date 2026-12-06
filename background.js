importScripts("lists.js");

function sessionKeys(list, tab) {
  return [list + "-results:" + tab, list + "-filters:" + tab];
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const tab = sender.tab?.id;
  if (tab === undefined || sender.frameId !== 0 || !sender.url) return;
  const page = new URL(sender.url);
  const list = ficbookLists[page.pathname.replace(/\/$/, "")];
  if (page.origin !== "https://ficbook.net" || !list) return;

  const [resultsKey, filtersKey] = sessionKeys(list.key, tab);
  let task;
  switch (message.type) {
    case "restore":
      task = chrome.storage.session.get([resultsKey, filtersKey])
        .then(items => ({results: items[resultsKey], filters: items[filtersKey]}));
      break;
    case "save-results":
      task = chrome.storage.session.set({[resultsKey]: message.value});
      break;
    case "save-filters":
      task = chrome.storage.session.set({[filtersKey]: message.value});
      break;
    default:
      return;
  }
  task.then(value => reply({ok: true, value}), () => reply({ok: false}));
  return true;
});

chrome.tabs.onRemoved.addListener(tab => {
  const keys = Object.values(ficbookLists).flatMap(list => sessionKeys(list.key, tab));
  chrome.storage.session.remove(keys).catch(console.warn);
});