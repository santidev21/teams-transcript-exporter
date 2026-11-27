browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab && sender.tab.id;

  if (msg.type === 'progress' && tabId != null) {
    const text = msg.status === 'scanning' ? `${Math.round(msg.pct)}%` : msg.status === 'done' ? '✓' : '';
    browser.browserAction.setBadgeBackgroundColor({ tabId, color: msg.status === 'error' ? '#c4314b' : '#5b5fc7' });
    browser.browserAction.setBadgeText({ tabId, text });
    return undefined;
  }

  if (msg.type === 'pickDone' && tabId != null) {
    browser.tabs.sendMessage(tabId, { type: 'stopPick' }).catch(() => {});
    return undefined;
  }

  // Done here (not in the popup) so the blob URL survives the popup closing.
  if (msg.type === 'download') {
    const url = URL.createObjectURL(new Blob([msg.text], { type: 'text/plain;charset=utf-8' }));
    return browser.downloads
      .download({ url, filename: msg.filename, saveAs: !!msg.saveAs })
      .then((id) => {
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return { ok: true, id };
      })
      .catch((e) => ({ ok: false, error: String(e.message || e) }));
  }
  return undefined;
});
