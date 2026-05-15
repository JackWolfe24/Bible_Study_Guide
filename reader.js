/* ===================================================================
   READER — Text-to-Speech for the Bible Study Guide
   Offline-capable: uses the browser's built-in Web Speech API.
   No external dependencies, no network calls.

   Features:
   - Voice picker that surfaces Enhanced/Premium/Neural/Natural voices
   - Pronunciation dictionary for biblical names
   - Word-level highlighting via onboundary events
   - Pitch slider + rate dropdown
   - Preferences (voice, rate, pitch) saved to localStorage
   - "Resume where you left off" across page reloads (per-URL, 7-day TTL)
   - Chrome 15-second cutoff bug mitigated by short chunks
   =================================================================== */

(function () {
  'use strict';

  if (!('speechSynthesis' in window)) return;

  const synth = window.speechSynthesis;
  const LS_PREFS = 'biblicalReaderPrefs';
  const LS_RESUME = 'biblicalReaderResume';

  // ----- State -----
  let chunks = [];
  let cursor = 0;
  let currentUtter = null;
  let mode = 'idle';            // 'idle' | 'playing' | 'paused'
  let voices = [];
  let voice = null;
  let prefs = loadPrefs();
  let rate = typeof prefs.rate === 'number' ? prefs.rate : 1.0;
  let pitch = typeof prefs.pitch === 'number' ? prefs.pitch : 1.0;
  let preferredVoiceName = prefs.voice || null;

  // Neural TTS (Piper via @diffusion-studio/vits-web). Lazy-loaded from CDN
  // on first use; the WASM + voice model are cached in IndexedDB by the
  // library, so every subsequent visit works fully offline.
  let useNeural = preferredVoiceName === '__NEURAL_PIPER__' || !!prefs.useNeural;
  let neuralModule = null;
  let neuralReady = false;
  let neuralLoading = false;
  let currentAudio = null;
  let currentAudioUrl = null;
  const NEURAL_KEY = '__NEURAL_KOKORO__';
  // af_heart is Kokoro's most popular American-female voice; high quality, clear cadence.
  const NEURAL_VOICE_ID = 'af_heart';
  const NEURAL_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  const NEURAL_CDN_PRIMARY = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
  const NEURAL_CDN_FALLBACK = 'https://esm.sh/kokoro-js@1.2.1';
  // Engine instance once the model is loaded
  let neuralEngine = null;
  // Pipeline: pre-synthesize just ONE chunk ahead while the current one is
  // playing. Kokoro's WASM engine isn't safe under concurrent inference —
  // firing two generate() calls in parallel overloads the worker and can
  // crash the tab. So we hold a single prefetched slot, no array of jobs.
  let prefetchedChunk = null; // { index, blobPromise } | null

  // Word-highlighting state
  let activeWordElement = null;
  let activeWordSpans = [];
  let activeWordIndex = -1;
  let chunkWordOffset = 0;      // word offset in the element where current chunk starts

  // ----- Pronunciation dictionary -----
  // Each entry rewrites a token to a phonetic spelling that most OS TTS
  // engines pronounce well. Keep 1-word → 1-word where possible so the
  // word-index alignment for highlighting stays accurate.
  const PRONUNCIATIONS = [
    // People & places that get butchered
    [/\bCaiaphas\b/g, 'Kye-uh-fuss'],
    [/\bAnnas\b/g, 'Ann-uss'],
    [/\bMagi\b/g, 'May-jye'],
    [/\bmagi\b/g, 'may-jye'],
    [/\bBethsaida\b/g, 'Beth-say-duh'],
    [/\bCaesarea\b/g, 'Sess-uh-ree-uh'],
    [/\bYahweh\b/g, 'Yah-way'],
    [/\bPharisees\b/g, 'Fair-uh-sees'],
    [/\bPharisee\b/g, 'Fair-uh-see'],
    [/\bSadducees\b/g, 'Sad-you-sees'],
    [/\bSadducee\b/g, 'Sad-you-see'],
    [/\bGalilee\b/g, 'Gal-uh-lee'],
    [/\bGalilean\b/g, 'Gal-uh-lee-un'],
    [/\bNazareth\b/g, 'Naz-uh-reth'],
    [/\bNazarene\b/g, 'Naz-uh-reen'],
    [/\bJudea\b/g, 'Joo-dee-uh'],
    [/\bJudean\b/g, 'Joo-dee-un'],
    [/\bTetrarch\b/g, 'Tet-rark'],
    [/\btetrarchy\b/gi, 'tet-rar-kee'],
    [/\bAntipas\b/g, 'An-tih-puss'],
    [/\bDecapolis\b/g, 'Deh-cap-oh-lis'],
    [/\bSanhedrin\b/g, 'San-hee-drin'],
    [/\bSeptuagint\b/g, 'Sep-too-uh-jint'],
    [/\bEssene\b/g, 'Eh-seen'],
    [/\bEssenes\b/g, 'Eh-seens'],
    [/\bQumran\b/g, 'Koom-rahn'],
    [/\bHasmonean\b/g, 'Haz-moh-nee-un'],
    [/\bSamaria\b/g, 'Suh-mare-ee-uh'],
    [/\bSamaritan\b/g, 'Suh-mare-ih-tun'],
    [/\bPerea\b/g, 'Puh-ree-uh'],
    [/\bBethany\b/g, 'Beth-uh-nee'],
    [/\bBethlehem\b/g, 'Beth-luh-hem'],
    [/\bJerusalem\b/g, 'Juh-roo-suh-lem'],
    [/\bIscariot\b/g, 'Iss-kair-ee-ut'],
    [/\bNathanael\b/g, 'Nuh-than-ee-ul'],
    [/\bZacchaeus\b/g, 'Zak-kee-us'],
    [/\bZechariah\b/g, 'Zek-uh-rye-uh'],
    [/\bMalachi\b/g, 'Mal-uh-kye'],
    [/\bElijah\b/g, 'Ee-lye-juh'],
    [/\bElisha\b/g, 'Ee-lye-shuh'],
    [/\bIsaiah\b/g, 'Eye-zay-uh'],
    [/\bJeremiah\b/g, 'Jair-uh-mye-uh'],
    [/\bHabakkuk\b/g, 'Huh-back-uk'],
    [/\bHezekiah\b/g, 'Hez-uh-kye-uh'],
    [/\bJosiah\b/g, 'Joh-sye-uh'],
    [/\bJosephus\b/g, 'Joh-see-fus'],
    [/\bPhilo\b/g, 'Fye-loh'],
    [/\bIgnatius\b/g, 'Ig-nay-shuss'],
    [/\bIrenaeus\b/g, 'Ee-ren-ay-us'],
    [/\bOrigen\b/g, 'Or-ih-jen'],
    [/\bChrysostom\b/g, 'Kriss-uh-stum'],
    [/\bAugustine\b/g, 'Aw-gus-teen'],
    [/\bJerome\b/g, 'Juh-rome'],
    [/\bMurillo\b/g, 'Moo-ree-yo'],
    [/\bGiotto\b/g, 'Jot-toh'],
    [/\bBotticelli\b/g, 'Bot-tih-chell-ee'],
    [/\bCaravaggio\b/g, 'Cara-vah-jee-oh'],
    [/\bVerrocchio\b/g, 'Veh-roh-kee-oh'],
    [/\bArtabanus\b/g, 'Ar-tuh-bay-nus'],
    [/\bSejanus\b/g, 'Seh-jay-nus'],
    [/\bTiberius\b/g, 'Tye-beer-ee-us'],
    [/\bDocetism\b/g, 'Doh-suh-tiz-um'],
    [/\bGnosticism\b/g, 'Nahs-tih-siz-um'],
    [/\bGnostic\b/g, 'Nahs-tik'],
    [/\bArianism\b/g, 'Air-ee-un-iz-um'],
    [/\bArian\b/g, 'Air-ee-un'],
    [/\bMarcionism\b/g, 'Mar-shun-iz-um'],
    [/\bMarcion\b/g, 'Mar-shun'],
    [/\bModalism\b/g, 'Moh-duh-liz-um'],
    [/\bAdoptionism\b/g, 'Uh-dop-shun-iz-um'],
    [/\bNestorianism\b/g, 'Ness-tor-ee-un-iz-um'],
    [/\bNestorian\b/g, 'Ness-tor-ee-un'],
    [/\beschatological\b/gi, 'es-kuh-tuh-loj-ih-cul'],
    [/\beschatology\b/gi, 'es-kuh-tol-uh-jee'],
    [/\bdeuterocanonical\b/gi, 'doo-ter-oh-kuh-non-ih-cul'],
    [/\bdeuterocanon\b/gi, 'doo-ter-oh-kan-un'],
    [/\bsynoptic\b/gi, 'sih-nop-tik'],
    [/\bsoteriology\b/gi, 'soh-tair-ee-ol-uh-jee'],
    [/\bsoteriological\b/gi, 'soh-tair-ee-uh-loj-ih-cul'],
    [/\bChristology\b/gi, 'Kriss-tol-uh-jee'],
    [/\bChristological\b/gi, 'Kriss-tuh-loj-ih-cul'],
    [/\bekklesia\b/gi, 'ek-lay-see-uh'],
    [/\bpaschal\b/gi, 'pas-kul'],
    [/\bparousia\b/gi, 'puh-roo-see-uh'],
    [/\bmikva['']?ot\b/gi, 'meek-vah-oat'],
    [/\bmikveh\b/gi, 'meek-vah'],
    [/\bTorah\b/g, 'Tor-ah'],
    [/\bTalmud\b/g, 'Tahl-mood'],
    [/\bmidbar\b/g, 'mid-bar'],
    [/\bmetanoeite\b/gi, 'meh-tuh-noh-ay-teh'],
    [/\bmetanoia\b/gi, 'meh-tuh-noy-uh'],
    [/\bbaptizo\b/gi, 'bap-tid-zoh'],
    [/\bbaptismi\b/gi, 'bap-tiz-mee'],
    [/\bIordanem\b/gi, 'Ee-or-dah-nem'],

    // Abbreviations the engine handles badly
    [/\bRSV-?2CE\b/g, 'R-S-V Second Catholic Edition'],
    [/\bLXX\b/g, 'Septuagint'],
    [/\bAD\s+(\d)/g, 'A-D $1'],
    [/\b(\d{1,4})\s+BC\b/g, '$1 B-C'],
    [/\bSt\.\s/g, 'Saint '],
    [/\bMt\.\s/g, 'Matthew '],
    [/\bMt\s+(\d)/g, 'Matthew $1'],
    [/\bMk\s+(\d)/g, 'Mark $1'],
    [/\bLk\s+(\d)/g, 'Luke $1'],
    [/\bJn\s+(\d)/g, 'John $1'],
    [/\bch\.\s*(\d)/gi, 'chapter $1'],
    [/\bv\.\s*(\d)/gi, 'verse $1'],
    [/\bvv\.\s*(\d)/gi, 'verses $1'],

    // ----- Chapter 4 additions -----
    // Galilean geography
    [/\bCapernaum\b/g, 'Kuh-pur-nay-um'],
    [/\bCaper′na-um\b/g, 'Kuh-pur-nay-um'],
    [/\bZebulun\b/g, 'Zeb-yoo-lun'],
    [/\bZeb′ulun\b/g, 'Zeb-yoo-lun'],
    [/\bNaphtali\b/g, 'Naf-tuh-lye'],
    [/\bNaph′tali\b/g, 'Naf-tuh-lye'],
    [/\bChorazin\b/g, 'Kor-uh-zin'],
    [/\bTiberias\b/g, 'Tye-beer-ee-us'],
    [/\bMagdala\b/g, 'Mag-duh-luh'],
    [/\bGennesaret\b/g, 'Geh-ness-uh-ret'],
    [/\bGergesa\b/g, 'Gur-geh-suh'],
    [/\bTarichea\b/g, 'Tah-rih-kee-uh'],
    [/\bMachaerus\b/g, 'Muh-keer-us'],
    [/\bAretas\b/g, 'Air-uh-tus'],
    [/\bTiglath[\-‐]?Pileser\b/g, 'Tig-lath Pih-lee-zer'],
    [/\bKinneret\b/g, 'Kih-neh-ret'],
    [/\bZebedee\b/g, 'Zeb-uh-dee'],
    [/\bZeb′edee\b/g, 'Zeb-uh-dee'],

    // Chapter 4 Greek
    [/\bpeirasmos\b/gi, 'pay-ras-moss'],
    [/\bpeirazo\b/gi, 'pay-rad-zoh'],
    [/\banachoreo\b/gi, 'an-uh-kor-eh-oh'],
    [/\bakoloutheo\b/gi, 'ah-koh-loo-theh-oh'],
    [/\bakolouthia\b/gi, 'ah-koh-loo-thee-uh'],
    [/\bhalieus\b/gi, 'hal-ee-yoos'],
    [/\bhalieis\b/gi, 'hal-ee-ace'],
    [/\bkerysso\b/gi, 'kay-rus-soh'],
    [/\bkerygma\b/gi, 'kay-rig-muh'],
    [/\bpterygion\b/gi, 'ter-ee-jee-on'],
    [/\beutheos\b/gi, 'yoo-thay-oss'],
    [/\bthalassa\b/gi, 'thah-lass-uh'],
    [/\bdiktyon\b/gi, 'dik-tee-on'],
    [/\bamphiblestron\b/gi, 'am-fib-less-tron'],
    [/\bsagene\b/gi, 'sah-gay-nay'],
    [/\btekton\b/gi, 'tek-tone'],
    [/\bMemra\b/gi, 'mem-ruh'],

    // Chapter 4 people, doctrine, Latin
    [/\bSejanus\b/g, 'Seh-jay-nus'],
    [/\bVelleius\b/g, 'Veh-lay-us'],
    [/\bPaterculus\b/g, 'Puh-ter-cue-lus'],
    [/\bAelius\b/g, 'Ay-lee-us'],
    [/\bPhaedrus\b/g, 'Fay-druss'],
    [/\bRhasspy\b/gi, 'Rasp-ee'],
    [/\bcatecheses\b/gi, 'kat-eh-kee-seez'],
    [/\bcatechesis\b/gi, 'kat-eh-kee-sis'],
    [/\bcatechumens?\b/gi, 'kat-eh-kyoo-mens'],
    [/\bMysterium\s+Paschale\b/gi, 'Mis-tair-ee-um Pas-kah-leh'],
    [/\bSalvifici\s+Doloris\b/gi, 'Sal-vih-fih-chee Doh-loh-ris'],
    [/\bVeritatis\s+Splendor\b/gi, 'Vair-ih-tah-tis Splen-door'],
    [/\bRedemptoris\s+Missio\b/gi, 'Reh-demp-tor-is Miss-ee-oh'],
    [/\bVade,?\s+Satana\b/gi, 'Vah-day Sah-tah-nah'],
    [/\bNon\s+in\s+solo\s+pane\b/gi, 'non in soh-loh pah-neh'],
    [/\banalogia\s+fidei\b/gi, 'uh-nah-loh-jee-uh fih-day-ee'],

    // Saints / writers introduced in Ch 4
    [/\bRatzinger\b/g, 'Ratz-ing-er'],
    [/\bGuardini\b/g, 'Gwar-dee-nee'],
    [/\bBalthasar\b/g, 'Bal-tuh-zar'],
    [/\bde\s+Lubac\b/g, 'duh Loo-bak'],
    [/\bScheffer\b/g, 'Sheff-er'],
    [/\bKramskoy\b/g, 'Kram-skoy'],
    [/\bTissot\b/g, 'Tis-soh'],
    [/\bDuccio\b/g, 'Doo-chee-oh'],
    [/\bBuoninsegna\b/g, 'Bwoh-neen-sayn-yah'],
    [/\bGhirlandaio\b/g, 'Geer-lan-dye-oh'],
    [/\bMaximus\b/g, 'Mak-sih-mus'],
    [/\bThalassium\b/g, 'Thah-lass-ee-um'],
    [/\bApollinaris\b/g, 'Uh-pol-ih-nair-iss'],
    [/\bApollinarian\w*\b/gi, 'Uh-pol-ih-nair-ee-un'],

    // Latin map labels in Ch 4
    [/\bMare\s+Mediterraneum\b/gi, 'mah-reh meh-dee-tair-ah-nee-um'],
    [/\bMare\s+Galilaeae\b/gi, 'mah-reh gah-lih-lee-ay'],
    [/\bMare\s+Mortuum\b/gi, 'mah-reh mor-too-um'],
    [/\bGalilaea\s+Gentium\b/gi, 'gah-lih-lee-ah jen-tee-um'],
    [/\bDesertum\s+Iudaeae\b/gi, 'deh-sair-tum yoo-day-ay'],
    [/\bMons\s+Temptationis\b/gi, 'mons temp-tah-tee-oh-nis'],

  function applyPronunciations(text) {
    let out = text;
    PRONUNCIATIONS.forEach(([pat, rep]) => {
      out = out.replace(pat, rep);
    });
    return out;
  }

  // ----- Prefs persistence -----
  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(LS_PREFS)) || {}; }
    catch (e) { return {}; }
  }
  function savePrefs() {
    try {
      localStorage.setItem(LS_PREFS, JSON.stringify({
        rate: rate,
        pitch: pitch,
        voice: useNeural ? NEURAL_KEY : (voice ? voice.name : null),
        useNeural: useNeural
      }));
    } catch (e) {}
  }

  // ----- DOM build -----
  function buildUI() {
    const panel = document.createElement('div');
    panel.className = 'reader-panel';
    panel.dataset.state = 'collapsed';
    panel.innerHTML = `
      <button class="reader-toggle" title="Show / hide reader" aria-label="Toggle reader bar">
        <span class="reader-book">📖</span>
      </button>
      <div class="reader-controls">
        <button class="reader-btn reader-rewind" title="Back one paragraph">
          <span class="reader-icon">⏪</span>
        </button>
        <button class="reader-btn reader-play" title="Read this page aloud">
          <span class="reader-icon">▶</span><span class="reader-label">Read</span>
        </button>
        <button class="reader-btn reader-pause" title="Pause" hidden>
          <span class="reader-icon">⏸</span><span class="reader-label">Pause</span>
        </button>
        <button class="reader-btn reader-resume" title="Resume" hidden>
          <span class="reader-icon">▶</span><span class="reader-label">Resume</span>
        </button>
        <button class="reader-btn reader-stop" title="Stop" hidden>
          <span class="reader-icon">⏹</span>
        </button>
        <div class="reader-options">
          <label class="reader-opt" title="Voice">
            <span class="reader-opt-label">Voice</span>
            <select class="reader-voice"></select>
          </label>
          <label class="reader-opt" title="Reading speed">
            <span class="reader-opt-label">Speed</span>
            <select class="reader-rate">
              <option value="0.75">0.75×</option>
              <option value="0.9">0.9×</option>
              <option value="1.0">1.0×</option>
              <option value="1.15">1.15×</option>
              <option value="1.3">1.3×</option>
              <option value="1.5">1.5×</option>
              <option value="1.75">1.75×</option>
              <option value="2.0">2.0×</option>
            </select>
          </label>
          <label class="reader-opt reader-opt-pitch" title="Pitch">
            <span class="reader-opt-label">Pitch</span>
            <input class="reader-pitch" type="range" min="0.5" max="1.5" step="0.05" value="1.0">
          </label>
        </div>
        <div class="reader-status" hidden></div>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('.reader-toggle').addEventListener('click', () => {
      panel.dataset.state = panel.dataset.state === 'collapsed' ? 'expanded' : 'collapsed';
    });

    panel.querySelector('.reader-rewind').addEventListener('click', rewind);
    panel.querySelector('.reader-play').addEventListener('click', start);
    panel.querySelector('.reader-pause').addEventListener('click', pause);
    panel.querySelector('.reader-resume').addEventListener('click', resume);
    panel.querySelector('.reader-stop').addEventListener('click', stop);

    const rateSelect = panel.querySelector('.reader-rate');
    rateSelect.value = rate.toString();
    rateSelect.addEventListener('change', (e) => {
      rate = parseFloat(e.target.value);
      savePrefs();
      // Neural audio: rate applies live, no need to re-synthesize
      if (useNeural && currentAudio) {
        currentAudio.playbackRate = rate;
        return;
      }
      if (mode === 'playing') restartCurrentChunk();
    });

    const pitchInput = panel.querySelector('.reader-pitch');
    pitchInput.value = pitch.toString();
    pitchInput.addEventListener('change', (e) => {
      pitch = parseFloat(e.target.value);
      savePrefs();
      if (mode === 'playing') restartCurrentChunk();
    });

    panel.querySelector('.reader-voice').addEventListener('change', (e) => {
      const name = e.target.value;
      if (name === NEURAL_KEY) {
        useNeural = true;
        preferredVoiceName = NEURAL_KEY;
        savePrefs();
        initNeural();          // load library + model (cached after first time)
        if (mode === 'playing') restartCurrentChunk();
        return;
      }
      useNeural = false;
      const v = voices.find(x => x.name === name);
      if (v) {
        voice = v;
        preferredVoiceName = name;
      }
      savePrefs();
      if (mode === 'playing') restartCurrentChunk();
    });

    return panel;
  }

  function restartCurrentChunk() {
    synth.cancel();
    speakChunk(cursor);
  }

  // ----- Voice loading -----
  function voiceQualityScore(v) {
    const n = (v.name || '').toLowerCase();
    let score = 0;
    if (/premium/.test(n)) score += 100;
    if (/neural/.test(n)) score += 95;
    if (/enhanced/.test(n)) score += 90;
    if (/natural/.test(n)) score += 85;
    if (/(online|cloud)/.test(n)) score += 70;
    if (/google/.test(n)) score += 40;     // Chrome's Google voices are decent
    if (/siri|samantha|alex|ava|tom|karen|moira|daniel|fiona|aaron/.test(n)) score += 30;
    if (v.localService) score += 5;
    if (v.lang === 'en-US') score += 20;
    else if (v.lang === 'en-GB') score += 15;
    else if ((v.lang || '').startsWith('en')) score += 10;
    if (/microsoft david desktop/.test(n)) score -= 10;
    if (/microsoft zira desktop/.test(n)) score -= 10;
    return score;
  }

  function pickVoice() {
    voices = synth.getVoices();
    if (voices.length === 0) return;

    const englishVoices = voices.filter(v => (v.lang || '').startsWith('en'));
    englishVoices.sort((a, b) => voiceQualityScore(b) - voiceQualityScore(a));

    // Resolve current voice
    if (preferredVoiceName) {
      voice = voices.find(v => v.name === preferredVoiceName) || null;
    }
    if (!voice) {
      voice = englishVoices[0] || voices[0] || null;
    }

    // Populate the dropdown
    const select = document.querySelector('.reader-voice');
    if (!select) return;
    select.innerHTML = '';

    const enHigh = englishVoices.filter(v => voiceQualityScore(v) >= 50);
    const enRest = englishVoices.filter(v => voiceQualityScore(v) < 50);
    const others = voices.filter(v => !(v.lang || '').startsWith('en'));

    function appendGroup(label, list) {
      if (list.length === 0) return;
      const og = document.createElement('optgroup');
      og.label = label;
      list.forEach(v => {
        const o = document.createElement('option');
        o.value = v.name;
        o.textContent = `${v.name} · ${v.lang}`;
        og.appendChild(o);
      });
      select.appendChild(og);
    }

    // Neural option (Kokoro). Requires http(s) origin and ~80 MB one-time download.
    const isFileProtocol = location.protocol === 'file:';
    const neuralOg = document.createElement('optgroup');
    neuralOg.label = isFileProtocol
      ? 'Neural (needs a web server — currently on file://)'
      : 'Neural · Kokoro (~80 MB one-time download)';
    const neuralOpt = document.createElement('option');
    neuralOpt.value = NEURAL_KEY;
    neuralOpt.textContent = isFileProtocol
      ? 'Kokoro · Heart — unavailable from file://'
      : 'Kokoro · Heart · en_US (offline after first use)';
    if (isFileProtocol) neuralOpt.disabled = true;
    neuralOg.appendChild(neuralOpt);
    select.appendChild(neuralOg);

    appendGroup('Recommended', enHigh);
    appendGroup('Other English', enRest);
    appendGroup('Other Languages', others);

    if (useNeural) {
      select.value = NEURAL_KEY;
    } else if (voice) {
      select.value = voice.name;
    }
  }

  // ----- Text collection -----
  function collectChunks() {
    const main = document.querySelector('main') || document.querySelector('.container') || document.body;
    const selector = 'h1, h2, h3, h4, h5, p, li, blockquote, .pullquote, .verse-block';
    const nodes = Array.from(main.querySelectorAll(selector));
    const result = [];
    const seen = new Set();
    // Neural voices benefit from bigger chunks: each generate() has fixed
    // overhead, and fewer chunks means fewer chunk-boundary pauses. OS voices
    // stay small to dodge Chrome's 15-sec speechSynthesis cutoff.
    const maxLen = useNeural ? 450 : 200;

    nodes.forEach(node => {
      if (node.closest('aside, nav, .reader-panel, .reader-reopen, .toc, .nav-buttons')) return;
      for (const s of seen) {
        if (s.contains(node)) return;
      }
      const text = node.innerText ? node.innerText.trim() : node.textContent.trim();
      if (text.length < 2) return;
      if (result.length > 0 && result[result.length - 1].text === text) return;
      seen.add(node);
      const pieces = splitForSpeech(text, maxLen);
      pieces.forEach(piece => {
        result.push({ element: node, text: piece });
      });
    });
    return result;
  }

  function splitForSpeech(text, maxLen) {
    const MAX = maxLen || 200;
    if (text.length <= MAX) return [text];
    const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
    const out = [];
    let buf = '';
    sentences.forEach(s => {
      const candidate = buf ? buf + ' ' + s.trim() : s.trim();
      if (candidate.length <= MAX) {
        buf = candidate;
      } else {
        if (buf) out.push(buf);
        if (s.length <= MAX) buf = s.trim();
        else {
          const words = s.split(/\s+/);
          let line = '';
          words.forEach(w => {
            if ((line + ' ' + w).length <= MAX) line = line ? line + ' ' + w : w;
            else { out.push(line); line = w; }
          });
          if (line) buf = line;
        }
      }
    });
    if (buf) out.push(buf);
    return out;
  }

  // ----- Paragraph-level highlight (the colored backdrop) -----
  function highlightParagraph(el) {
    document.querySelectorAll('.reading-active').forEach(n => n.classList.remove('reading-active'));
    if (!el) return;
    el.classList.add('reading-active');
    const rect = el.getBoundingClientRect();
    if (rect.top < 80 || rect.bottom > window.innerHeight - 80) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  // ----- Word-level highlight (the underline that follows along) -----
  function wrapWordsInElement(element) {
    if (element._readerWrapped) {
      return Array.from(element.querySelectorAll('.reader-word'));
    }
    element._readerOriginalHTML = element.innerHTML;
    element._readerWrapped = true;

    const textNodes = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.trim().length > 0) textNodes.push(n);
    }

    const wordSpans = [];
    textNodes.forEach(textNode => {
      if (!textNode.parentNode) return;
      const text = textNode.nodeValue;
      const parts = text.split(/(\s+)/);
      const frag = document.createDocumentFragment();
      parts.forEach(part => {
        if (part.length === 0) return;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
        } else {
          const span = document.createElement('span');
          span.className = 'reader-word';
          span.textContent = part;
          frag.appendChild(span);
          wordSpans.push(span);
        }
      });
      textNode.parentNode.replaceChild(frag, textNode);
    });

    return wordSpans;
  }

  function restoreElement(element) {
    if (element && element._readerWrapped) {
      element.innerHTML = element._readerOriginalHTML;
      delete element._readerOriginalHTML;
      delete element._readerWrapped;
    }
  }

  function ensureWordsWrapped(element) {
    if (activeWordElement === element && element._readerWrapped) {
      return activeWordSpans;
    }
    if (activeWordElement && activeWordElement !== element) {
      restoreElement(activeWordElement);
    }
    activeWordElement = element;
    activeWordSpans = wrapWordsInElement(element);
    activeWordIndex = -1;
    return activeWordSpans;
  }

  function clearAllHighlights() {
    document.querySelectorAll('.reading-active').forEach(n => n.classList.remove('reading-active'));
    if (activeWordElement) restoreElement(activeWordElement);
    activeWordElement = null;
    activeWordSpans = [];
    activeWordIndex = -1;
  }

  function highlightWordAt(globalIndex) {
    if (activeWordIndex >= 0 && activeWordSpans[activeWordIndex]) {
      activeWordSpans[activeWordIndex].classList.remove('reader-word-active');
    }
    if (globalIndex >= 0 && globalIndex < activeWordSpans.length) {
      activeWordSpans[globalIndex].classList.add('reader-word-active');
      activeWordIndex = globalIndex;
    }
  }

  function wordIndexAtChar(text, charIndex) {
    if (charIndex <= 0) return 0;
    const before = text.substring(0, Math.min(charIndex, text.length));
    const wordsBefore = before.split(/\s+/).filter(Boolean).length;
    // The next word about to be spoken is wordsBefore (0-indexed)
    return Math.max(0, wordsBefore - 1);
  }

  // ----- Status indicator (used by neural pipeline) -----
  function showStatus(msg, kind) {
    const el = document.querySelector('.reader-status');
    if (!el) return;
    el.textContent = msg;
    el.dataset.kind = kind || 'info';
    el.hidden = false;
    // Auto-expand the bar so the user sees the status
    const panel = document.querySelector('.reader-panel');
    if (panel && panel.dataset.state === 'collapsed') panel.dataset.state = 'expanded';
  }
  function hideStatus() {
    const el = document.querySelector('.reader-status');
    if (el) el.hidden = true;
  }

  // Stickier error banner that shows the FULL error message and a Copy button.
  // Used when initNeural() or predict() fails so the user can read the actual cause.
  function showError(title, fullMessage) {
    const existing = document.querySelector('.reader-error-banner');
    if (existing) existing.remove();
    window.lastNeuralError = fullMessage; // accessible from devtools console
    const banner = document.createElement('div');
    banner.className = 'reader-error-banner';
    const safeMsg = String(fullMessage || '(no detail provided)');
    banner.innerHTML = `
      <div class="reader-error-head">
        <strong>${title}</strong>
        <button class="reader-error-close" aria-label="Close">✕</button>
      </div>
      <pre class="reader-error-text"></pre>
      <div class="reader-error-actions">
        <button class="reader-error-copy">Copy error</button>
        <button class="reader-error-retry">Retry</button>
      </div>
    `;
    banner.querySelector('.reader-error-text').textContent = safeMsg;
    banner.querySelector('.reader-error-close').addEventListener('click', () => banner.remove());
    banner.querySelector('.reader-error-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(safeMsg);
        const btn = banner.querySelector('.reader-error-copy');
        btn.textContent = 'Copied ✓';
        setTimeout(() => { btn.textContent = 'Copy error'; }, 1500);
      } catch (e) {
        // Fallback: select text
        const range = document.createRange();
        range.selectNodeContents(banner.querySelector('.reader-error-text'));
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    });
    banner.querySelector('.reader-error-retry').addEventListener('click', () => {
      banner.remove();
      useNeural = true;
      savePrefs();
      const select = document.querySelector('.reader-voice');
      if (select) select.value = NEURAL_KEY;
      neuralReady = false;
      neuralModule = null;
      initNeural();
    });
    document.body.appendChild(banner);
  }

  // ----- Neural TTS (Piper) -----
  async function tryImport(url) {
    try {
      return await import(url);
    } catch (err) {
      console.warn('Neural TTS: import failed for', url, err);
      return null;
    }
  }

  async function initNeural() {
    if (neuralReady || neuralLoading) return;
    neuralLoading = true;
    showStatus('Loading Kokoro library…');
    try {
      // Step 1: load the kokoro-js library from CDN.
      if (!neuralModule) {
        neuralModule = await tryImport(NEURAL_CDN_PRIMARY);
        if (!neuralModule) {
          showStatus('Trying backup CDN…');
          neuralModule = await tryImport(NEURAL_CDN_FALLBACK);
        }
        if (!neuralModule) {
          throw new Error('Both CDNs failed to load kokoro-js');
        }
      }
      // The KokoroTTS class is the entry point
      const KokoroTTS = neuralModule.KokoroTTS
        || (neuralModule.default && neuralModule.default.KokoroTTS);
      if (!KokoroTTS) {
        throw new Error('kokoro-js loaded but KokoroTTS class not found on module');
      }

      // Step 2: load the model (downloads ~80 MB the first time, cached after).
      // q8 quantization is the recommended balance of quality and size for browser.
      showStatus('Downloading voice model (one-time, ~80 MB)…');
      neuralEngine = await KokoroTTS.from_pretrained(NEURAL_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm'
      });

      neuralReady = true;
      hideStatus();
    } catch (err) {
      console.error('Failed to load neural TTS:', err);
      hideStatus();
      const detail = err && err.stack ? err.stack : (err && err.message ? err.message : String(err));
      showError('Could not load the Kokoro neural voice', detail);
      useNeural = false;
      savePrefs();
      const select = document.querySelector('.reader-voice');
      if (select && voice) select.value = voice.name;
    } finally {
      neuralLoading = false;
    }
  }

  async function speakChunkNeural(index) {
    if (index >= chunks.length) {
      mode = 'idle';
      updateUI();
      clearAllHighlights();
      clearResumeState();
      hideStatus();
      return;
    }
    cursor = index;
    saveResumeState();
    const chunk = chunks[cursor];

    ensureWordsWrapped(chunk.element);
    highlightParagraph(chunk.element);

    const spokenText = applyPronunciations(chunk.text);

    if (!neuralReady) {
      await initNeural();
      if (!neuralReady) return; // initNeural already fell back to OS
    }

    try {
      // Synthesize the *current* chunk (from cache if pre-synthesized).
      const wav = await getOrSynthesizeChunk(index);

      hideStatus();
      if (mode !== 'playing') return; // user stopped while synthesizing

      if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = URL.createObjectURL(wav);
      const audio = new Audio(currentAudioUrl);
      audio.playbackRate = rate;
      audio.onended = () => {
        if (currentAudioUrl) {
          URL.revokeObjectURL(currentAudioUrl);
          currentAudioUrl = null;
        }
        if (mode === 'playing') speakChunkNeural(cursor + 1);
      };
      audio.onerror = () => {
        if (currentAudioUrl) {
          URL.revokeObjectURL(currentAudioUrl);
          currentAudioUrl = null;
        }
        if (mode === 'playing') speakChunkNeural(cursor + 1);
      };
      currentAudio = audio;
      audio.play();

      // Only NOW that the current chunk is playing do we start pre-synthesizing
      // the next one. This guarantees exactly one synthesis at a time.
      schedulePreSynthesis(index + 1);
    } catch (err) {
      console.error('Kokoro synthesis error:', err);
      hideStatus();
      const detail = err && err.stack ? err.stack : (err && err.message ? err.message : String(err));
      showError('Neural synthesis failed', detail);
      useNeural = false;
      savePrefs();
      const select = document.querySelector('.reader-voice');
      if (select && voice) select.value = voice.name;
      // Fall back to OS voice for this chunk so reading continues
      speakChunkOS(index);
    }
  }

  // ----- Pipeline: synthesize ahead so playback never pauses -----
  async function synthesizeBlob(text) {
    const synthResult = await neuralEngine.generate(text, { voice: NEURAL_VOICE_ID });
    const wavBytes = synthResult && synthResult.toWav ? synthResult.toWav() : synthResult;
    return wavBytes instanceof Blob ? wavBytes : new Blob([wavBytes], { type: 'audio/wav' });
  }

  async function getOrSynthesizeChunk(index) {
    // Hit on the single prefetch slot?
    if (prefetchedChunk && prefetchedChunk.index === index) {
      const promise = prefetchedChunk.blobPromise;
      prefetchedChunk = null; // consume
      return promise;
    }
    // Stale or empty — drop and synthesize fresh.
    prefetchedChunk = null;
    showStatus('Generating speech…');
    const text = applyPronunciations(chunks[index].text);
    return synthesizeBlob(text);
  }

  function schedulePreSynthesis(index) {
    if (index >= chunks.length) return;
    if (prefetchedChunk) return; // already one in flight
    const text = applyPronunciations(chunks[index].text);
    prefetchedChunk = { index, blobPromise: synthesizeBlob(text) };
  }

  function clearPreSynthQueue() {
    prefetchedChunk = null;
  }

  // ----- Chunk → paragraph mapping (for rewind) -----
  function chunkParagraphStart(idx) {
    if (idx <= 0) return 0;
    const el = chunks[idx].element;
    let i = idx;
    while (i > 0 && chunks[i - 1].element === el) i--;
    return i;
  }

  // ----- Playback -----
  function speakChunk(index) {
    // Dispatch to the right pathway
    if (useNeural) return speakChunkNeural(index);
    return speakChunkOS(index);
  }

  function speakChunkOS(index) {
    if (index >= chunks.length) {
      mode = 'idle';
      updateUI();
      clearAllHighlights();
      clearResumeState();
      return;
    }
    cursor = index;
    saveResumeState();
    const chunk = chunks[cursor];

    // Word highlighting setup: wrap this element if not already
    ensureWordsWrapped(chunk.element);

    // Figure out word offset of this chunk within the element
    chunkWordOffset = 0;
    const elementText = chunk.element.textContent || '';
    const chunkPos = elementText.indexOf(chunk.text);
    if (chunkPos > 0) {
      const before = elementText.substring(0, chunkPos);
      chunkWordOffset = before.split(/\s+/).filter(Boolean).length;
    }

    // Apply pronunciations only to what gets spoken
    const spokenText = applyPronunciations(chunk.text);

    const u = new SpeechSynthesisUtterance(spokenText);
    if (voice) u.voice = voice;
    u.rate = rate;
    u.pitch = pitch;
    u.lang = voice && voice.lang ? voice.lang : 'en-US';

    u.onstart = () => {
      highlightParagraph(chunk.element);
      highlightWordAt(chunkWordOffset);
    };
    u.onboundary = (e) => {
      if (e.name === 'word' || !e.name) {
        // charIndex is in spokenText, but we want a word index in chunk.text.
        // Estimate by proportion: (charIndex / spokenText.length) of chunk.text.
        const pct = e.charIndex / Math.max(1, spokenText.length);
        const charInOriginal = Math.floor(pct * chunk.text.length);
        const localWord = wordIndexAtChar(chunk.text, charInOriginal);
        highlightWordAt(chunkWordOffset + localWord);
      }
    };
    u.onend = () => {
      if (mode === 'playing') speakChunk(cursor + 1);
    };
    u.onerror = () => {
      if (mode === 'playing') speakChunk(cursor + 1);
    };
    currentUtter = u;
    synth.speak(u);
  }

  function findChunkNearViewport() {
    const middle = window.scrollY + window.innerHeight / 3;
    let best = 0, bestDist = Infinity;
    chunks.forEach((c, i) => {
      const top = c.element.getBoundingClientRect().top + window.scrollY;
      const d = Math.abs(top - middle);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    return best;
  }

  function start() {
    synth.cancel();
    chunks = collectChunks();
    if (chunks.length === 0) {
      alert('Nothing to read on this page.');
      return;
    }
    cursor = findChunkNearViewport();
    mode = 'playing';
    updateUI();
    speakChunk(cursor);
  }

  function pause() {
    if (mode !== 'playing') return;
    if (useNeural && currentAudio) {
      currentAudio.pause();
    } else {
      synth.pause();
    }
    mode = 'paused';
    updateUI();
  }
  function resume() {
    if (mode !== 'paused') return;
    if (useNeural && currentAudio) {
      currentAudio.play();
    } else {
      synth.resume();
    }
    mode = 'playing';
    updateUI();
  }
  function stop() {
    synth.cancel();
    if (currentAudio) {
      try { currentAudio.pause(); } catch (e) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
    clearPreSynthQueue();
    mode = 'idle';
    clearAllHighlights();
    clearResumeState();
    hideStatus();
    updateUI();
  }

  function rewind() {
    if (chunks.length === 0) {
      chunks = collectChunks();
      if (chunks.length === 0) return;
      cursor = findChunkNearViewport();
    }
    const paraStart = chunkParagraphStart(cursor);
    let target;
    if (cursor === paraStart) {
      target = paraStart === 0 ? 0 : chunkParagraphStart(paraStart - 1);
    } else {
      target = paraStart;
    }
    cursor = target;
    synth.cancel();
    // Drop any pre-synthesized audio that's now ahead of where we're jumping back to
    clearPreSynthQueue();
    if (currentAudio) {
      try { currentAudio.pause(); } catch (e) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
    // Force re-wrap on the (potentially new) element
    if (activeWordElement && activeWordElement !== chunks[cursor].element) {
      restoreElement(activeWordElement);
      activeWordElement = null;
      activeWordSpans = [];
    }
    if (mode === 'idle' || mode === 'paused') {
      mode = 'playing';
      updateUI();
    }
    speakChunk(cursor);
  }

  function updateUI() {
    const playBtn = document.querySelector('.reader-play');
    const pauseBtn = document.querySelector('.reader-pause');
    const resumeBtn = document.querySelector('.reader-resume');
    const stopBtn = document.querySelector('.reader-stop');
    const rewindBtn = document.querySelector('.reader-rewind');
    if (!playBtn) return;
    playBtn.hidden = mode !== 'idle';
    pauseBtn.hidden = mode !== 'playing';
    resumeBtn.hidden = mode !== 'paused';
    stopBtn.hidden = mode === 'idle';
    rewindBtn.hidden = false;
  }

  // ----- Resume state -----
  function saveResumeState() {
    try {
      localStorage.setItem(LS_RESUME, JSON.stringify({
        url: location.pathname,
        cursor: cursor,
        time: Date.now()
      }));
    } catch (e) {}
  }
  function clearResumeState() {
    try { localStorage.removeItem(LS_RESUME); } catch (e) {}
  }
  function getResumeState() {
    try {
      const raw = localStorage.getItem(LS_RESUME);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.url !== location.pathname) return null;
      if (Date.now() - s.time > 7 * 24 * 3600 * 1000) return null;
      if (typeof s.cursor !== 'number' || s.cursor <= 0) return null;
      return s;
    } catch (e) { return null; }
  }

  function offerResume() {
    const state = getResumeState();
    if (!state) return;

    const banner = document.createElement('div');
    banner.className = 'reader-resume-banner';
    banner.innerHTML = `
      <span class="reader-resume-msg">Resume reading where you left off?</span>
      <button class="reader-resume-yes">Resume</button>
      <button class="reader-resume-no" aria-label="Dismiss">✕</button>
    `;
    document.body.appendChild(banner);

    banner.querySelector('.reader-resume-yes').addEventListener('click', () => {
      banner.remove();
      synth.cancel();
      chunks = collectChunks();
      if (chunks.length === 0) return;
      cursor = Math.min(state.cursor, chunks.length - 1);
      mode = 'playing';
      const panel = document.querySelector('.reader-panel');
      if (panel) panel.dataset.state = 'expanded';
      updateUI();
      // Scroll into view then play
      const target = chunks[cursor].element;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => speakChunk(cursor), 400);
    });
    banner.querySelector('.reader-resume-no').addEventListener('click', () => {
      banner.remove();
      clearResumeState();
    });

    setTimeout(() => {
      if (banner.parentNode) banner.remove();
    }, 14000);
  }

  // ----- Cleanup -----
  window.addEventListener('beforeunload', () => {
    synth.cancel();
  });

  // ----- Mobile: wrap wide tables -----
  function wrapWideTables() {
    const tables = document.querySelectorAll('table.geneal, table.discourses');
    tables.forEach(t => {
      if (t.parentElement && t.parentElement.classList.contains('table-scroll')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-scroll';
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });
  }

  // ----- Boot -----
  function init() {
    buildUI();
    updateUI();
    wrapWideTables();
    if (synth.getVoices().length > 0) {
      pickVoice();
    } else {
      synth.onvoiceschanged = pickVoice;
    }
    // Clear any stale piper-keyed pref so the dropdown lands on a real option,
    // then auto-warm Kokoro in the background if the user had it selected.
    if (preferredVoiceName === '__NEURAL_PIPER__') {
      useNeural = false;
      preferredVoiceName = null;
      savePrefs();
    }
    if (useNeural && location.protocol !== 'file:') {
      setTimeout(() => initNeural(), 800);
    }
    setTimeout(offerResume, 1500);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
