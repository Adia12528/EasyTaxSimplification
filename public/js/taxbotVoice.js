// Combined Voice Assistant: handles navigation commands and tax questions for TaxBot page
// Uses Web Speech API (webkitSpeechRecognition) — best in Chromium browsers

const NAV_COMMANDS = {
  dashboard: '/dashboard',
  'file taxes': '/filing/start',
  logout: '/auth/logout',
  settings: '/settings',
  'tax calendar': '/features/calendar',
  'refund history': '/features/refund-history',
  'document vault': '/features/documents',
  'tax bot': '/taxbot',
  support: '/features/support',
  'privacy policy': '/features/privacy',
  security: '/features/security',
  'tax calculator': '/features/calculator',
};

function findNavCommand(spoken) {
  const s = spoken.toLowerCase();
  let best = null;
  let bestScore = 0;
  Object.keys(NAV_COMMANDS).forEach(cmd => {
    let score = 0;
    if (s === cmd) score = 100;
    else if (cmd.includes(s) || s.includes(cmd)) score = 80;
    else {
      const sw = s.split(/\s+/);
      const cw = cmd.split(/\s+/);
      score = sw.filter(w => cw.includes(w)).length * 20;
    }
    if (score > bestScore) { bestScore = score; best = cmd; }
  });
  return bestScore > 0 ? best : null;
}

function startCombinedVoice() {
  const statusEl = document.getElementById('voice-assistant-status');
  if (!statusEl) return; // no status element — nothing to update

  if (!('webkitSpeechRecognition' in window)) {
    alert('Voice recognition not supported in this browser. Try Chrome or Edge.');
    return;
  }

  const recognition = new webkitSpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-US';

  recognition.onstart = function() {
    statusEl.textContent = 'Listening...';
  };
  recognition.onend = function() {
    // keep the last message for a short time then clear
    setTimeout(() => { statusEl.textContent = ''; }, 2000);
  };
  recognition.onerror = function(e) {
    statusEl.textContent = 'Error: ' + (e.error || 'unknown');
  };
  recognition.onresult = function(event) {
    const transcript = event.results[0][0].transcript;
    // Try to match a navigation command first
    const match = findNavCommand(transcript);
    if (match) {
      statusEl.textContent = `Navigating to: ${match}`;
      setTimeout(() => { window.location.href = NAV_COMMANDS[match]; }, 900);
      return;
    }

    // Otherwise forward as a TaxBot question
    statusEl.textContent = `Asking TaxBot: ${transcript}`;
    if (window.askQuestion) {
      window.askQuestion(transcript);
    } else {
      // fallback to a web search
      window.open('https://www.google.com/search?q=' + encodeURIComponent(transcript + ' tax India'), '_blank');
    }
  };

  recognition.start();
}

window.addEventListener('DOMContentLoaded', function() {
  const btn = document.getElementById('voice-assistant-btn');
  if (btn) {
    btn.addEventListener('click', startCombinedVoice);
    btn.title = 'Click and speak: navigation commands or tax questions. Try: "What is Section 80C?", "Open Dashboard", "File taxes"';
  }
});
