// Applies a saved light/dark choice before the page paints; with none saved, the device decides.
try { var t = localStorage.getItem("servops-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) {}
