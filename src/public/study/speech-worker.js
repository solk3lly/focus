// MathJax's default bootstrap uses a blob URL. Keep Focus's self-only script policy.
self.maps = new URL('./reader-assets/mathjax/sre/mathmaps', self.location).href;
importScripts('./reader-assets/mathjax/sre/speech-worker.js');
