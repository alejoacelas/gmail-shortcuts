// background.js — chrome.debugger trusted click service
//
// The content script cannot dispatch isTrusted:true mouse events.
// chrome.debugger's Input.dispatchMouseEvent can.
// This service worker manages attach/click/detach for the content script.

const attachedTabs = new Set();

function sendDebuggerCommand(target, method, params) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(target, method, params, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result);
      }
    });
  });
}

function attachDebugger(tabId) {
  return new Promise((resolve, reject) => {
    if (attachedTabs.has(tabId)) return resolve();
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        attachedTabs.add(tabId);
        resolve();
      }
    });
  });
}

function detachDebugger(tabId) {
  return new Promise((resolve) => {
    if (!attachedTabs.has(tabId)) return resolve();
    chrome.debugger.detach({ tabId }, () => {
      attachedTabs.delete(tabId);
      // Ignore errors on detach (tab may already be closed)
      resolve();
    });
  });
}

async function dispatchClick(tabId, x, y) {
  const target = { tabId };
  const common = { x, y, button: "left", clickCount: 1 };

  await sendDebuggerCommand(target, "Input.dispatchMouseEvent", {
    type: "mouseMoved",
    ...common,
  });
  await sendDebuggerCommand(target, "Input.dispatchMouseEvent", {
    type: "mousePressed",
    ...common,
  });
  // Brief delay between press and release for reliability
  await new Promise((r) => setTimeout(r, 50));
  await sendDebuggerCommand(target, "Input.dispatchMouseEvent", {
    type: "mouseReleased",
    ...common,
  });
}

// Clean up if a tab with an attached debugger is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
});

// Also clean up on debugger detach events (e.g. user closes devtools banner)
chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId) attachedTabs.delete(source.tabId);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (!tabId) {
    sendResponse({ error: "No tab ID" });
    return;
  }

  if (msg.action === "debuggerAttach") {
    attachDebugger(tabId)
      .then(() => sendResponse({ success: true }))
      .catch((e) => sendResponse({ error: e.message }));
    return true; // async response
  }

  if (msg.action === "debuggerDetach") {
    detachDebugger(tabId)
      .then(() => sendResponse({ success: true }))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }

  if (msg.action === "trustedClick") {
    if (!attachedTabs.has(tabId)) {
      sendResponse({ error: "Debugger not attached. Call debuggerAttach first." });
      return;
    }
    dispatchClick(tabId, msg.x, msg.y)
      .then(() => sendResponse({ success: true }))
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }
});
