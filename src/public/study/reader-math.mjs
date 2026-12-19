let loading;
export function clearReadingMath(element) {
  if (element && typeof globalThis.MathJax?.typesetClear === 'function')
    globalThis.MathJax.typesetClear([element]);
}
export async function typesetReadingMath(element) {
  if (
    !element ||
    (!element.querySelector('math, .reading-tex') &&
      !/\\[([]/.test(element.textContent))
  )
    return;
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      globalThis.MathJax = {
        loader: {
          load: ['[tex]/cancel'],
          paths: {
            mathjax: '/study/reader-assets/mathjax',
            fonts: '/study/reader-assets/fonts',
          },
        },
        output: {
          font: 'mathjax-newcm',
          fontPath: '/study/reader-assets/fonts/%%FONT%%-font',
        },
        svg: {
          fontCache: 'local',
          dynamicPrefix:
            '/study/reader-assets/fonts/mathjax-newcm-font/svg/dynamic',
        },
        tex: {
          inlineMath: [['\\(', '\\)']],
          displayMath: [['\\[', '\\]']],
          packages: {
            '[-]': ['require', 'autoload', 'noundefined'],
            '[+]': ['cancel'],
          },
        },
        options: {
          enableMenu: false,
          ignoreHtmlClass: 'reading-no-math',
          processHtmlClass: 'reading-tex',
        },
        startup: { typeset: false },
      };
      const script = document.createElement('script');
      script.src = '/study/reader-assets/mathjax/tex-mml-svg.js';
      script.onload = () => {
        const { startup } = globalThis.MathJax;
        startup.promise.then(() => {
          startup.adaptor.createWorker = (onmessage) => {
            const worker = new Worker('/study/speech-worker.js');
            worker.onmessage = onmessage;
            return worker;
          };
          resolve();
        }).catch(reject);
      };
      script.onerror = () =>
        reject(
          new Error('The local mathematics renderer could not be loaded.'),
        );
      document.head.append(script);
    }).catch((error) => {
      loading = null;
      throw error;
    });
  }
  await loading;
  if (element.isConnected) {
    await globalThis.MathJax.typesetPromise([element]);
    // Navigation can replace the body while fonts are still loading.
    if (!element.isConnected) clearReadingMath(element);
    else {
      for (const math of element.querySelectorAll(
        'mjx-container:not([display="true"])',
      )) {
        const svg = math.querySelector(':scope > svg');
        if (!svg) continue;
        // Keep MathJax's baseline while the inline box owns any horizontal
        // overflow. The SVG retains its intrinsic size at every reading font.
        math.style.setProperty(
          '--reading-math-baseline',
          svg.style.verticalAlign || '0',
        );
        math.classList.add('reading-inline-math');
      }
    }
  }
}
