/* Main controller: connects UI, chat API, voice, character and quick actions. */
(function () {
  "use strict";

  const UI = window.JarvisUI;
  const Voice = window.JarvisVoice;
  const Act = window.JarvisActions;

  const SESSION_KEY = "jarvis.session";
  const SPEAK_KEY = "jarvis.speakReplies";
  let sessionId = localStorage.getItem(SESSION_KEY);
  if (!sessionId) {
    sessionId = "s" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(SESSION_KEY, sessionId);
  }
  let busy = false;
  let deferredInstall = null;

  const $ = (id) => document.getElementById(id);

  // ----- status and character state ---------------------------------------
  function setStatus(kind) {
    // kind: ready | listening | thinking | speaking
    const text = { ready: UI.t("ready"), listening: UI.t("listening"), thinking: UI.t("thinking"), speaking: UI.t("speaking") }[kind];
    $("status-text").textContent = text;
    $("waves").classList.toggle("active", kind === "listening" || kind === "speaking");
    $("mic-btn").classList.toggle("listening", kind === "listening");
    if (window.Koyel) window.Koyel.setState(kind === "ready" ? "idle" : kind);
  }

  // ----- chat --------------------------------------------------------------
  function speakIfEnabled(text) {
    const enabled = localStorage.getItem(SPEAK_KEY) !== "false";
    if (enabled && Voice.ttsSupported()) Voice.speak(text);
  }

  async function fetchJson(url, options) {
    const res = await fetch(url, options);
    let data = {};
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function handleWeatherCommand() {
    const data = await UI.refreshWeather();
    if (!data) return "আবহাওয়ার তথ্য এখন পাওয়া যাচ্ছে না।";
    return `${data.city}-এ এখন ${Math.round(data.temperature_c)} ডিগ্রি সেলসিয়াস, ${data.condition}।`;
  }

  async function sendMessage(rawText, options = {}) {
    const text = (rawText || "").trim();
    if (!text || busy) return;
    busy = true;
    $("send-btn").disabled = true;
    UI.addBubble("user", text);

    // 1) Local commands (time, date, weather, apps, search) run without AI.
    const action = Act.parseCommand(text);
    if (action) {
      let reply = null;
      if (action.type === "weather") {
        setStatus("thinking");
        reply = await handleWeatherCommand();
      } else {
        reply = Act.runLocal(action);
      }
      if (reply) {
        UI.addBubble("ai", reply);
        speakIfEnabled(reply);
      }
      finish(!!reply);
      return;
    }

    // 2) Everything else goes to Gemini through the backend.
    const typing = UI.addBubble("ai", "…", "typing");
    setStatus("thinking");
    try {
      const data = await fetchJson("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, session_id: sessionId }),
      });
      typing.remove();
      UI.addBubble("ai", data.reply);
      if (data.saved_memory) {
        UI.toast(UI.t("memory_saved"));
        loadMemories();
      }
      speakIfEnabled(data.reply);
      finish(true);
    } catch (err) {
      typing.remove();
      UI.addBubble("ai", err.message || "সমস্যা হয়েছে।", "error");
      finish(false);
    }
  }

  function finish(ok) {
    busy = false;
    $("send-btn").disabled = false;
    if (!Voice.isSpeaking() && !Voice.isListening()) setStatus("ready");
    if (ok === false) {
      // keep focus on input for quick retry
      $("chat-input").focus();
    }
  }

  async function loadHistory() {
    try {
      const data = await fetchJson(`/api/history?session_id=${encodeURIComponent(sessionId)}`);
      data.messages.forEach((m) => UI.addBubble(m.role === "user" ? "user" : "ai", m.content));
    } catch (e) { /* first visit or server down */ }
  }

  async function clearChat() {
    try {
      await fetchJson(`/api/history?session_id=${encodeURIComponent(sessionId)}`, { method: "DELETE" });
      $("chat-log").innerHTML = "";
      UI.toast(UI.t("cleared"));
    } catch (e) {
      UI.toast("চ্যাট মুছতে সমস্যা হয়েছে।");
    }
  }

  // ----- memory ------------------------------------------------------------
  async function loadMemories() {
    try {
      const data = await fetchJson("/api/memory");
      UI.renderMemories(data.memories, deleteMemory);
    } catch (e) {
      UI.renderMemories([], deleteMemory);
    }
  }

  async function addMemory(text) {
    try {
      await fetchJson("/api/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text }),
      });
      UI.toast(UI.t("memory_saved"));
      loadMemories();
    } catch (e) {
      UI.toast(e.message);
    }
  }

  async function deleteMemory(id) {
    try {
      await fetchJson(`/api/memory/${id}`, { method: "DELETE" });
      loadMemories();
    } catch (e) {
      UI.toast(e.message);
    }
  }

  // ----- voice -------------------------------------------------------------
  function setupVoice() {
    if (!Voice.isSupported()) {
      $("mic-btn").disabled = true;
      $("mic-btn").title = UI.t("mic_unsupported");
      $("wake-toggle").disabled = true;
    }
    Voice.configure({
      getLocale: () => UI.locale(),
      onInterim: (text) => { $("chat-input").value = text; },
      onFinal: (text) => {
        $("chat-input").value = "";
        sendMessage(text, { fromVoice: true });
      },
      onState: (state) => {
        if (state === "listening") setStatus("listening");
        else if (!busy && !Voice.isSpeaking()) setStatus("ready");
      },
      onSpeaking: (on) => {
        $("stop-speak-btn").classList.toggle("hidden", !on);
        if (on) setStatus("speaking");
        else if (!busy) setStatus("ready");
      },
      onError: (err) => {
        if (err === "not-allowed" || err === "service-not-allowed") UI.toast(UI.t("mic_denied"));
        else if (err === "no-speech") UI.toast(UI.t("no_speech"));
        else if (err === "start-failed") UI.toast(UI.t("mic_unsupported"));
      },
    });

    $("mic-btn").addEventListener("click", () => {
      if (Voice.isSpeaking()) Voice.stopSpeaking();
      if (Voice.isListening()) {
        Voice.stopListening();
        return;
      }
      if (!Voice.isSupported()) { UI.toast(UI.t("mic_unsupported")); return; }
      Voice.startListening();
    });

    $("stop-speak-btn").addEventListener("click", () => Voice.stopSpeaking());

    $("wake-toggle").addEventListener("change", (e) => {
      Voice.setWakeWord(e.target.checked);
      UI.toast(e.target.checked ? '"Hey JARVIS" চালু হয়েছে' : '"Hey JARVIS" বন্ধ হয়েছে');
    });

    // Restore voice settings
    $("voice-rate").value = localStorage.getItem("jarvis.rate") || "1";
    $("voice-pitch").value = localStorage.getItem("jarvis.pitch") || "1.1";
    $("speak-replies").checked = localStorage.getItem(SPEAK_KEY) !== "false";
  }

  // ----- quick actions -----------------------------------------------------
  function setupQuickActions() {
    document.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.action;
        if (action === "google") {
          const q = prompt("Google-এ কী খুঁজবেন?");
          if (q) Act.googleSearch(q);
        } else if (action === "youtube") {
          Act.openUrl("https://www.youtube.com/");
        } else if (action === "music") {
          const q = prompt("কোন গান চালাবেন?");
          if (q) Act.musicSearch(q);
        } else if (action === "time") {
          sendMessage("time");
        } else if (action === "weather") {
          UI.refreshWeather();
        } else if (action === "website") {
          const site = prompt("ওয়েবসাইট ঠিকানা লিখুন (যেমন: wikipedia.org)");
          if (site) Act.openWebsite(site);
        } else if (action === "app") {
          Act.openApp(btn.dataset.app);
        }
      });
    });

    $("more-toggle").addEventListener("click", () => $("more-panel").classList.toggle("hidden"));
    $("clear-chat").addEventListener("click", clearChat);
    $("reset-voice").addEventListener("click", () => {
      localStorage.removeItem("jarvis.rate");
      localStorage.removeItem("jarvis.pitch");
      Voice.stopSpeaking();
      $("voice-rate").value = "1";
      $("voice-pitch").value = "1.1";
      UI.toast("ভয়েস সেটিংস রিসেট হয়েছে।");
    });
    $("weather-refresh").addEventListener("click", () => UI.refreshWeather());
  }

  // ----- settings, language, fullscreen, install ----------------------------
  function setupSettings() {
    $("settings-open").addEventListener("click", () => $("settings-modal").classList.remove("hidden"));
    $("settings-close").addEventListener("click", () => $("settings-modal").classList.add("hidden"));
    $("settings-modal").addEventListener("click", (e) => {
      if (e.target.id === "settings-modal") $("settings-modal").classList.add("hidden");
    });
    $("voice-rate").addEventListener("input", (e) => localStorage.setItem("jarvis.rate", e.target.value));
    $("voice-pitch").addEventListener("input", (e) => localStorage.setItem("jarvis.pitch", e.target.value));
    $("speak-replies").addEventListener("change", (e) => {
      localStorage.setItem(SPEAK_KEY, e.target.checked ? "true" : "false");
      if (!e.target.checked) Voice.stopSpeaking();
    });
  }

  function setupLanguage() {
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        UI.setLang(btn.dataset.lang);
        $("greeting").textContent = UI.t("greeting");
        $("chat-input").placeholder = UI.t("chat_placeholder");
        $("send-btn").textContent = UI.t("send");
        if (Voice.isListening()) Voice.stopListening();
        UI.refreshWeather();
      });
    });
  }

  function setupFullscreenAndInstall() {
    $("fullscreen-btn").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {
          UI.toast("এই ব্রাউজারে ফুলস্ক্রিন সমর্থিত নয়।");
        });
      } else {
        document.exitFullscreen && document.exitFullscreen();
      }
    });

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstall = e;
      $("install-btn").classList.remove("hidden");
    });
    $("install-btn").addEventListener("click", async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      $("install-btn").classList.add("hidden");
    });
    window.addEventListener("appinstalled", () => $("install-btn").classList.add("hidden"));

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => { /* optional */ });
    }
  }

  // ----- boot --------------------------------------------------------------
  function setupChatForm() {
    $("chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("chat-input");
      const text = input.value;
      input.value = "";
      sendMessage(text);
    });
    $("memory-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("memory-input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      addMemory(text);
    });
  }

  function boot() {
    UI.init();
    $("greeting").textContent = UI.t("greeting");
    if (window.Koyel) window.Koyel.init($("stage"));
    setupVoice();
    setupQuickActions();
    setupSettings();
    setupLanguage();
    setupChatForm();
    setupFullscreenAndInstall();
    loadHistory();
    loadMemories();
    UI.refreshWeather();
    setStatus("ready");
    $("chat-input").placeholder = UI.t("chat_placeholder");
    $("send-btn").textContent = UI.t("send");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
