(function () {
  "use strict";

  let managementMode = false;
  let currentIndex = 0;
  let inEmailView = false;

  // --- Helpers ---

  function getRows() {
    return document.querySelectorAll("tr.zA");
  }

  function isInbox() {
    const h = location.hash;
    return h === "#inbox" || h.startsWith("#inbox?") || h === "" || h === "#";
  }

  function isEmailView() {
    return /^#inbox\/[A-Za-z0-9]+/.test(location.hash);
  }

  function isUserTyping() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea") return true;
    if (el.getAttribute("contenteditable") === "true") return true;
    if (el.getAttribute("role") === "textbox") return true;
    return false;
  }

  // --- Indicator overlay ---

  function createIndicator() {
    let el = document.getElementById("gmail-shortcuts-indicator");
    if (el) return el;
    el = document.createElement("div");
    el.id = "gmail-shortcuts-indicator";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = "Management Mode";
    el.appendChild(title);

    const keys = document.createElement("div");
    const bindings = [
      ["n", ""], ["p", " navigate · "],
      ["s", " save · "], ["d", " delete · "],
      ["b", ""], ["Enter", " browse · "], ["Esc", " exit"],
    ];
    for (const [k, suffix] of bindings) {
      const kbd = document.createElement("kbd");
      kbd.textContent = k;
      keys.appendChild(kbd);
      if (suffix) keys.appendChild(document.createTextNode(suffix));
    }
    el.appendChild(keys);

    document.body.appendChild(el);
    return el;
  }

  function showIndicator() {
    const el = createIndicator();
    // Force reflow so the transition plays on first show
    el.classList.remove("visible");
    void el.offsetHeight;
    el.classList.add("visible");
  }

  function hideIndicator() {
    const el = document.getElementById("gmail-shortcuts-indicator");
    if (el) el.classList.remove("visible");
  }

  // --- Highlight ---

  function clearHighlight() {
    document.querySelectorAll("tr.zA.gmail-shortcuts-active").forEach((r) => {
      r.classList.remove("gmail-shortcuts-active");
    });
  }

  function highlightCurrent() {
    clearHighlight();
    const rows = getRows();
    if (rows.length === 0) {
      exitMode();
      return;
    }
    currentIndex = Math.max(0, Math.min(currentIndex, rows.length - 1));
    const row = rows[currentIndex];
    row.classList.add("gmail-shortcuts-active");
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // --- Mode management ---

  function enterMode() {
    const rows = getRows();
    if (rows.length === 0) return;
    managementMode = true;
    currentIndex = 0;
    highlightCurrent();
    showIndicator();
  }

  function exitMode() {
    managementMode = false;
    clearHighlight();
    hideIndicator();
  }

  // --- Debugger helpers (trusted clicks via chrome.debugger) ---

  function sendBgMessage(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (response && response.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
      });
    });
  }

  function debuggerAttach() {
    return sendBgMessage({ action: "debuggerAttach" });
  }

  function debuggerDetach() {
    return sendBgMessage({ action: "debuggerDetach" });
  }

  async function trustedClick(element) {
    const rect = element.getBoundingClientRect();
    return sendBgMessage({
      action: "trustedClick",
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    });
  }

  // --- Actions ---

  function waitForElement(selector, timeout = 2000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(selector);
      if (existing) return resolve(existing);
      const observer = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) {
          observer.disconnect();
          resolve(el);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => {
        observer.disconnect();
        reject(new Error("Timeout waiting for " + selector));
      }, timeout);
    });
  }

  function waitForRowRemoval(row, timeout = 2000) {
    return new Promise((resolve) => {
      if (!document.contains(row)) return resolve();
      const observer = new MutationObserver(() => {
        if (!document.contains(row)) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => {
        observer.disconnect();
        resolve();
      }, timeout);
    });
  }

  function clickCheckbox(row) {
    const checkbox = row.querySelector('div[role="checkbox"]');
    if (checkbox) checkbox.click();
    return checkbox;
  }

  function uncheckCheckbox(row) {
    const checkbox = row.querySelector('div[role="checkbox"]');
    if (checkbox && checkbox.getAttribute("aria-checked") === "true") {
      checkbox.click();
    }
  }

  function findMenuItemByText(text) {
    const items = document.querySelectorAll('div[role="menuitem"]');
    for (const item of items) {
      const label = item.querySelector(".J-N-Jz");
      if (label && label.textContent.trim() === text) {
        const rect = item.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return item;
      }
    }
    return null;
  }

  function waitForMenuItemByText(text, timeout = 2000) {
    return new Promise((resolve, reject) => {
      const existing = findMenuItemByText(text);
      if (existing) return resolve(existing);
      const observer = new MutationObserver(() => {
        const el = findMenuItemByText(text);
        if (el) {
          observer.disconnect();
          resolve(el);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => {
        observer.disconnect();
        reject(new Error("Timeout waiting for menu item: " + text));
      }, timeout);
    });
  }

  function closeOpenMenus() {
    // Click body to dismiss any open popups without dispatching Escape
    document.body.click();
  }

  async function doSave() {
    const rows = getRows();
    if (rows.length === 0) return;
    const row = rows[currentIndex];
    clickCheckbox(row);

    try {
      await new Promise((r) => setTimeout(r, 150));
      const moveBtn = document.querySelector('[aria-label="Move to"]');
      if (!moveBtn) {
        uncheckCheckbox(row);
        return;
      }

      await debuggerAttach();
      try {
        await trustedClick(moveBtn);
        const target = await waitForMenuItemByText("ASaved");
        await trustedClick(target);
        await debuggerDetach();
        await waitForRowRemoval(row);
      } catch (inner) {
        await debuggerDetach();
        throw inner;
      }
    } catch {
      closeOpenMenus();
      uncheckCheckbox(row);
      return;
    }

    afterRowRemoved();
  }

  async function doDelete() {
    const rows = getRows();
    if (rows.length === 0) return;
    const row = rows[currentIndex];
    clickCheckbox(row);

    try {
      await new Promise((r) => setTimeout(r, 150));
      const delBtn = document.querySelector('[aria-label="Delete"]');
      if (!delBtn) {
        uncheckCheckbox(row);
        return;
      }

      await debuggerAttach();
      try {
        await trustedClick(delBtn);
        await debuggerDetach();
        await waitForRowRemoval(row);
      } catch (inner) {
        await debuggerDetach();
        throw inner;
      }
    } catch {
      uncheckCheckbox(row);
      return;
    }

    afterRowRemoved();
  }

  function afterRowRemoved() {
    const rows = getRows();
    if (rows.length === 0) {
      exitMode();
      return;
    }
    currentIndex = Math.min(currentIndex, rows.length - 1);
    highlightCurrent();
  }

  function waitForRows(timeout = 2000) {
    return new Promise((resolve) => {
      const rows = getRows();
      if (rows.length > 0) return resolve(rows);
      const observer = new MutationObserver(() => {
        const r = getRows();
        if (r.length > 0) {
          observer.disconnect();
          resolve(r);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => {
        observer.disconnect();
        resolve(getRows());
      }, timeout);
    });
  }

  async function doSaveEmailView() {
    goBackToInbox();
    await waitForRows();
    // Small extra delay for Gmail to settle
    await new Promise((r) => setTimeout(r, 200));
    await doSave();
  }

  async function doDeleteEmailView() {
    goBackToInbox();
    await waitForRows();
    await new Promise((r) => setTimeout(r, 200));
    await doDelete();
  }

  function doBrowse() {
    const rows = getRows();
    if (rows.length === 0) return;
    const row = rows[currentIndex];
    const cell = row.querySelector("td.xY.a4W");
    if (cell) {
      clearHighlight();
      cell.click();
      inEmailView = true;
    }
  }

  function goBackToInbox() {
    const backBtn = document.querySelector('[aria-label="Back to Inbox"]');
    if (backBtn) {
      backBtn.click();
    } else {
      location.hash = "#inbox";
    }
    inEmailView = false;
  }

  // --- Keyboard handler ---

  document.addEventListener(
    "keydown",
    (e) => {
      // Don't intercept when user is typing
      if (isUserTyping()) return;

      const key = e.key;

      // Tab to enter mode
      if (key === "Tab" && !managementMode && !inEmailView && isInbox()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        enterMode();
        return;
      }

      // Escape handling
      if (key === "Escape") {
        if (inEmailView) {
          e.preventDefault();
          e.stopImmediatePropagation();
          goBackToInbox();
          // Re-highlight after returning — wait for inbox to load
          setTimeout(() => {
            if (managementMode) highlightCurrent();
          }, 500);
          return;
        }
        if (managementMode) {
          e.preventDefault();
          e.stopImmediatePropagation();
          exitMode();
          return;
        }
      }

      // All remaining keys only work in management mode
      if (!managementMode) return;

      switch (key) {
        case "n": {
          e.preventDefault();
          e.stopImmediatePropagation();
          const rows = getRows();
          if (currentIndex < rows.length - 1) {
            currentIndex++;
            highlightCurrent();
          }
          break;
        }
        case "p": {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (currentIndex > 0) {
            currentIndex--;
            highlightCurrent();
          }
          break;
        }
        case "s": {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (inEmailView) doSaveEmailView();
          else doSave();
          break;
        }
        case "d": {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (inEmailView) doDeleteEmailView();
          else doDelete();
          break;
        }
        case "Enter":
        case "b": {
          e.preventDefault();
          e.stopImmediatePropagation();
          doBrowse();
          break;
        }
      }
    },
    true
  ); // Capture phase to intercept before Gmail's handlers

  // --- Hash change listener ---

  window.addEventListener("hashchange", () => {
    if (isEmailView()) {
      inEmailView = true;
      clearHighlight();
    } else if (isInbox()) {
      inEmailView = false;
      // Re-highlight if still in management mode
      if (managementMode) {
        setTimeout(() => highlightCurrent(), 300);
      }
    } else {
      // Navigated away from inbox entirely
      if (managementMode) exitMode();
      inEmailView = false;
    }
  });
})();
