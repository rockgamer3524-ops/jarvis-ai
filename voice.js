/* Voice module using browser Web Speech APIs (free, no API key).
 * - Speech-to-text: SpeechRecognition / webkitSpeechRecognition
 * - Text-to-speech: speechSynthesis, prefers a female voice in the selected language
 * - Wake word: optional "Hey JARVIS" detection by keeping recognition running
 * Exposed as window.JarvisVoice. */
(function () {
  "use strict";

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const TTS = window.speechSynthesis || null;

  const WAKE_WORDS = ["hey jarvis", "hey jarvis,", "হেই জার্ভিস", "হে জার্ভিস", "हे जार्विस", "हेय जार्विस", "हे जारविस"];
  const FEMALE_HINTS = /female|woman|girl|samantha|zira|heera|kalpana|sonia|google.*(bn|hi)|microsoft.*(bn|hi)|natasha|neerja|aditi|swara|sangeeta/i;

  let recognition = null;
  let listening = false;
  let wakeEnabled = false;
  let wakeActive = false;       // true after wake word, while the command is captured
  let wakeRestartTimer = null;
  let callbacks = {
    onInterim: () => {},
    onFinal: () => {},
    onState: () => {},          // "listening" | "idle" | "error"
    onSpeaking: () => {},       // true | false
    onError: () => {},
    getLocale: () => "en-US",
  };

  function isSupported() { return !!SR; }
  function ttsSupported() { return !!TTS && typeof SpeechSynthesisUtterance !== "undefined"; }

  function configure(options) {
    callbacks = Object.assign(callbacks, options || {});
  }

  // ----- speech to text ----------------------------------------------------
  function createRecognition(continuous) {
    const rec = new SR();
    rec.lang = callbacks.getLocale();
    rec.continuous = continuous;
    rec.interimResults = !continuous;
    rec.maxAlternatives = 1;
    return rec;
  }

  function startListening() {
    if (!SR) { callbacks.onError("unsupported"); return false; }
    stopRecognition();
    recognition = createRecognition(false);
    listening = true;
    callbacks.onState("listening");

    recognition.onresult = (event) => {
      let interim = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (interim) callbacks.onInterim(interim);
      if (finalText.trim()) callbacks.onFinal(finalText.trim());
    };
    recognition.onerror = (event) => {
      listening = false;
      callbacks.onState("idle");
      callbacks.onError(event.error || "error");
    };
    recognition.onend = () => {
      listening = false;
      if (!wakeEnabled) callbacks.onState("idle");
    };

    try {
      recognition.start();
      return true;
    } catch (err) {
      listening = false;
      callbacks.onState("idle");
      callbacks.onError("start-failed");
      return false;
    }
  }

  function stopRecognition() {
    if (recognition) {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try { recognition.abort(); } catch (e) { /* ignore */ }
      recognition = null;
    }
    listening = false;
  }

  function stopListening() {
    stopRecognition();
    callbacks.onState("idle");
  }

  // ----- wake word ---------------------------------------------------------
  function containsWake(text) {
    const lower = text.toLowerCase();
    return WAKE_WORDS.find((w) => lower.includes(w));
  }

  function startWakeLoop() {
    if (!SR || !wakeEnabled) return;
    clearTimeout(wakeRestartTimer);
    stopRecognition();
    const rec = createRecognition(true);
    recognition = rec;

    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const text = last[0].transcript.trim();
      if (!text) return;
      const hit = containsWake(text);
      if (hit) {
        // Anything after the wake word is treated as the command.
        const idx = text.toLowerCase().indexOf(hit);
        const command = text.slice(idx + hit.length).replace(/^[\s,.:!?-]+/, "").trim();
        callbacks.onState("listening");
        if (last.isFinal && command) {
          callbacks.onFinal(command);
        } else if (!command) {
          wakeActive = true;   // next final result is the command
          callbacks.onInterim("…");
        }
      } else if (wakeActive && last.isFinal) {
        wakeActive = false;
        callbacks.onFinal(text);
      }
      if (wakeActive === false && last.isFinal && !hit) callbacks.onState("idle");
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        wakeEnabled = false;
        callbacks.onError("not-allowed");
        callbacks.onState("idle");
      }
    };
    rec.onend = () => {
      // Browsers stop continuous recognition after silence; restart while enabled.
      if (wakeEnabled) wakeRestartTimer = setTimeout(startWakeLoop, 400);
    };
    try { rec.start(); } catch (e) { wakeRestartTimer = setTimeout(startWakeLoop, 1000); }
  }

  function setWakeWord(on) {
    wakeEnabled = !!on;
    if (wakeEnabled) {
      startWakeLoop();
    } else {
      clearTimeout(wakeRestartTimer);
      wakeActive = false;
      stopRecognition();
      callbacks.onState("idle");
    }
  }

  // ----- text to speech ----------------------------------------------------
  let voiceCache = null;
  function loadVoices() {
    if (!ttsSupported()) return [];
    const list = TTS.getVoices();
    if (list && list.length) voiceCache = list;
    return voiceCache || [];
  }
  if (ttsSupported()) {
    TTS.onvoiceschanged = () => loadVoices();
    loadVoices();
  }

  function pickVoice(lang) {
    const voices = loadVoices();
    if (!voices.length) return null;
    const short = lang.split("-")[0];
    const matching = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(short));
    const pool = matching.length ? matching : voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
    return pool.find((v) => FEMALE_HINTS.test(v.name)) || pool[0] || voices[0];
  }

  function chunkText(text) {
    // Chrome stops long utterances, so speak sentence-sized chunks.
    const parts = text.match(/[^.!?।॥]+[.!?।॥]?/g) || [text];
    const chunks = [];
    let buf = "";
    parts.forEach((p) => {
      if ((buf + p).length > 180) { if (buf) chunks.push(buf.trim()); buf = p; }
      else buf += p;
    });
    if (buf.trim()) chunks.push(buf.trim());
    return chunks;
  }

  function speak(text, options = {}) {
    if (!ttsSupported() || !text) return false;
    stopSpeaking();
    const lang = options.lang || callbacks.getLocale();
    const voice = pickVoice(lang);
    const rate = Number(localStorage.getItem("jarvis.rate")) || 1;
    const pitch = Number(localStorage.getItem("jarvis.pitch")) || 1.1;
    const chunks = chunkText(text);
    let index = 0;

    const speakNext = () => {
      if (index >= chunks.length) {
        callbacks.onSpeaking(false);
        return;
      }
      const utter = new SpeechSynthesisUtterance(chunks[index++]);
      utter.lang = lang;
      if (voice) utter.voice = voice;
      utter.rate = rate;
      utter.pitch = pitch;
      utter.onend = speakNext;
      utter.onerror = () => { callbacks.onSpeaking(false); };
      TTS.speak(utter);
    };

    callbacks.onSpeaking(true);
    speakNext();
    return true;
  }

  function stopSpeaking() {
    if (ttsSupported()) TTS.cancel();
    callbacks.onSpeaking(false);
  }

  function isSpeaking() { return ttsSupported() && TTS.speaking; }

  window.JarvisVoice = {
    configure, isSupported, ttsSupported,
    startListening, stopListening, setWakeWord,
    speak, stopSpeaking, isSpeaking,
    isListening: () => listening,
    hasBengaliVoice: () => loadVoices().some((v) => /^bn/i.test(v.lang)),
  };
})();
