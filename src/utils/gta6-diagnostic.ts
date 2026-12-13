/* GTA 6 Diagnostic v0.2
 *
 * Solo diagnostica: legge informazioni e le scrive nella console.
 * Non modifica richieste o risposte e non invia dati da nessuna parte.
 * Non registra mai intestazioni, corpi delle richieste, cookie o parametri degli URL.
 */

const VERSION = '0.2';
const TAG = '[GTA6 Diagnostic]';

type SiteKind = 'classic' | 'new' | 'other';

// ---------- Esclusione dei dati sensibili ----------

const REDACTIONS: Array<[RegExp, string]> = [
    // Intestazioni di autorizzazione
    [/\b(Bearer|Basic|XBL3\.0|MSAuth1\.0)\s+[^\s"',;]+/gi, '$1 [redatto]'],
    // Token JWT
    [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[token]'],
    // Coppie chiave=valore sensibili
    [/\b(access_token|refresh_token|id_token|token|code|session|sid|auth|authorization|password|pwd|key|secret|signature|sig)=([^&\s"']+)/gi, '$1=[redatto]'],
    // Indirizzi email
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
    // Indirizzi IPv4
    [/(?<![\/\d.])\b(?:\d{1,3}\.){3}\d{1,3}\b(?![\d.])/g, '[ip]'],
    // XUID e altri ID numerici lunghi
    [/\b\d{12,}\b/g, '[id]'],
    // Lunghe stringhe casuali (token, chiavi)
    [/\b[A-Za-z0-9+_-]{40,}={0,2}/g, '[dato]'],
];

export function sanitizeText(input: unknown): string {
    let text = typeof input === 'string' ? input : String(input);
    for (const [pattern, replacement] of REDACTIONS) {
        text = text.replace(pattern, replacement);
    }
    return text.length > 1500 ? text.substring(0, 1500) + '…' : text;
}

// Tiene solo dominio e percorso; toglie parametri, frammenti e identificativi
export function sanitizeUrl(input: string | URL | undefined | null): string {
    if (!input) {
        return '';
    }

    try {
        const url = new URL(String(input), window.location.href);
        const path = url.pathname
            // GUID (sessioni, dispositivi)
            .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{id}')
            // Numeri lunghi (XUID, ID utente)
            .replace(/\d{6,}/g, '{n}')
            // Segmenti lunghi e casuali
            .replace(/\/[A-Za-z0-9_-]{32,}(?=\/|$)/g, '/{x}');
        return url.host + path;
    } catch (e) {
        return '[url non valido]';
    }
}

function log(level: 'info' | 'warn', message: string, data?: unknown) {
    let line = `${TAG} ${message}`;
    if (typeof data !== 'undefined') {
        try {
            line += ' ' + JSON.stringify(data);
        } catch (e) {
            line += ' [dati non leggibili]';
        }
    }
    line = sanitizeText(line);
    level === 'warn' ? console.warn(line) : console.info(line);
}

// ---------- Sito ----------

function getSiteKind(): SiteKind {
    const host = window.location.hostname;
    if (host === 'play.xbox.com') {
        return 'new';
    }
    if (host === 'www.xbox.com') {
        return 'classic';
    }
    return 'other';
}

function isClassicPlayPage(): boolean {
    return !!window.location.pathname.match(/^\/[a-zA-Z]{2}-[a-zA-Z]{2}\/play/);
}

// ---------- User-Agent ----------

function getUserAgentInfo() {
    const nav = window.navigator as any;
    const original: string = nav.orgUserAgent || nav.userAgent;
    const effective: string = nav.userAgent;
    const uaData = nav.userAgentData;

    return {
        effective,
        original,
        spoofed: original !== effective,
        platform: nav.platform,
        mobile: uaData ? uaData.mobile : undefined,
        uaPlatform: uaData ? uaData.platform : undefined,
        brands: uaData && uaData.brands ? uaData.brands.map((b: any) => `${b.brand} ${b.version}`) : undefined,
    };
}

// ---------- Compatibilità ----------

function getVideoCodecs(): string[] {
    try {
        const caps = (window as any).RTCRtpReceiver?.getCapabilities?.('video');
        if (!caps) {
            return [];
        }
        const names = new Set<string>();
        for (const codec of caps.codecs) {
            names.add(codec.mimeType.replace('video/', ''));
        }
        return Array.from(names);
    } catch (e) {
        return [];
    }
}

function hasWebGL2(): boolean {
    try {
        return !!document.createElement('canvas').getContext('webgl2');
    } catch (e) {
        return false;
    }
}

function checkCompatibility() {
    const codecs = getVideoCodecs();
    const features = {
        webRtc: typeof window.RTCPeerConnection === 'function',
        mediaSource: typeof (window as any).MediaSource === 'function',
        webGl2: hasWebGL2(),
        webGpu: 'gpu' in navigator,
        gamepadApi: typeof navigator.getGamepads === 'function',
        pointerLock: 'requestPointerLock' in Element.prototype,
        fullscreen: 'requestFullscreen' in Element.prototype,
        wakeLock: 'wakeLock' in navigator,
        h264: codecs.includes('H264'),
        hevc: codecs.includes('H265'),
        av1: codecs.includes('AV1'),
        codecs,
    };

    log('info', 'Compatibilità browser', features);

    const problems: string[] = [];
    !features.webRtc && problems.push('WebRTC mancante: lo streaming non può partire');
    !features.h264 && problems.push('Codec H264 non disponibile');
    !features.gamepadApi && problems.push('API controller mancante');
    !features.webGl2 && problems.push('WebGL2 non disponibile');
    !features.mediaSource && problems.push('MediaSource mancante');

    for (const problem of problems) {
        log('warn', 'Compatibilità: ' + problem);
    }
}

function checkBetterXcloudOnSite(site: SiteKind) {
    if (site === 'new') {
        log('warn', 'Compatibilità: sito nuovo play.xbox.com. Better xCloud è fatto per www.xbox.com/play, quindi le sue funzioni restano spente; è attiva solo la diagnostica');
    } else if (site === 'classic' && !isClassicPlayPage()) {
        log('info', 'Pagina fuori da /play: Better xCloud non si attiva qui', { path: window.location.pathname });
    } else if (site === 'other') {
        log('warn', 'Compatibilità: dominio non previsto', { host: window.location.hostname });
    }
}

function watchErrorPage() {
    window.addEventListener('load', () => {
        window.setTimeout(() => {
            // Pagina "Ci dispiace..." del sito classico
            if (document.body && document.body.classList.contains('legacyBackground')) {
                log('warn', 'Compatibilità: il sito ha mostrato la pagina di errore');
            }

            // Il sito nuovo può rimandare a quello classico, o viceversa
            const now = getSiteKind();
            log('info', 'Pagina caricata', { site: now, url: sanitizeUrl(window.location.href) });
        }, 3000);
    });
}

// ---------- Monitoraggio HTTP ----------

const STATIC_FILE = /\.(js|mjs|css|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|json\.map|map)$/i;
const statusCounts: Record<string, number> = {};
let summaryTimer: number | null = null;

function isInteresting(url: string): boolean {
    const path = url.substring(url.indexOf('/'));
    if (STATIC_FILE.test(path)) {
        return false;
    }
    // Telemetria: non serve per la diagnostica
    if (/(events\.data\.microsoft|browser\.events|dc\.services|demdex|sentry\.io|arc\.msn)/.test(url)) {
        return false;
    }
    return true;
}

function recordResponse(method: string, rawUrl: string, status: number, startTime: number) {
    const url = sanitizeUrl(rawUrl);
    if (!isInteresting(url)) {
        return;
    }

    const ms = Math.round(performance.now() - startTime);
    const bucket = status === 0 ? 'rete' : `${Math.floor(status / 100)}xx`;
    statusCounts[bucket] = (statusCounts[bucket] || 0) + 1;

    if (status === 0) {
        log('warn', 'HTTP errore di rete', { method, url, ms });
    } else if (status >= 400) {
        log('warn', `HTTP ${status}`, { method, url, ms });
    } else if (/xboxlive\.com|gssv|xhome|xcloud/i.test(url)) {
        // Le chiamate dello streaming le registriamo sempre
        log('info', `HTTP ${status}`, { method, url, ms });
    }

    if (summaryTimer === null) {
        summaryTimer = window.setTimeout(() => {
            summaryTimer = null;
            log('info', 'Riepilogo HTTP (60 s)', { ...statusCounts });
        }, 60 * 1000);
    }
}

function wrapFetch(target: typeof window.fetch): typeof window.fetch {
    if ((target as any).__gta6Diag) {
        return target;
    }

    const wrapped = function(this: any, input: RequestInfo | URL, init?: RequestInit) {
        const start = performance.now();
        let method = 'GET';
        let url = '';
        try {
            if (input instanceof Request) {
                method = input.method;
                url = input.url;
            } else {
                url = String(input);
            }
            if (init && init.method) {
                method = init.method;
            }
        } catch (e) {}

        const promise = target.call(this, input as any, init);
        promise.then(
            response => recordResponse(method.toUpperCase(), url, response.status, start),
            () => recordResponse(method.toUpperCase(), url, 0, start),
        );
        return promise;
    } as typeof window.fetch;

    (wrapped as any).__gta6Diag = true;
    return wrapped;
}

function monitorFetch() {
    // Better xCloud sostituisce window.fetch più tardi: con questa proprietà
    // anche la sua versione viene avvolta e il monitoraggio resta attivo.
    let current = wrapFetch(window.fetch);
    try {
        Object.defineProperty(window, 'fetch', {
            configurable: true,
            enumerable: true,
            get: () => current,
            set: (value: typeof window.fetch) => {
                current = wrapFetch(value);
            },
        });
    } catch (e) {
        window.fetch = current;
    }
}

function monitorXhr() {
    const proto = XMLHttpRequest.prototype as any;
    const nativeOpen = proto.open;
    const nativeSend = proto.send;

    proto.open = function(method: string, url: string | URL, ...rest: any[]) {
        this.__gta6Diag = { method: String(method).toUpperCase(), url: String(url), start: 0 };
        return nativeOpen.call(this, method, url, ...rest);
    };

    proto.send = function(...args: any[]) {
        const info = this.__gta6Diag;
        if (info) {
            info.start = performance.now();
            this.addEventListener('loadend', () => {
                recordResponse(info.method, info.url, this.status, info.start);
            }, { once: true });
        }
        return nativeSend.apply(this, args);
    };
}

// ---------- Errori ----------

function watchErrors() {
    window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
        const reason: any = e.reason;
        log('warn', 'Promise rifiutata: ' + String(reason && (reason.message || reason) || 'sconosciuto'));
    });

    window.addEventListener('error', (e: ErrorEvent) => {
        log('warn', `Errore: ${e.message}`, { file: sanitizeUrl(e.filename), line: e.lineno });
    });

    document.addEventListener('securitypolicyviolation', (e: SecurityPolicyViolationEvent) => {
        log('warn', 'Compatibilità: bloccato dalla CSP del sito', {
            directive: e.violatedDirective,
            blocked: sanitizeUrl(e.blockedURI),
        });
    });
}

// ---------- Avvio ----------

let started = false;

export function startGta6Diagnostic() {
    if (started) {
        return;
    }
    started = true;

    const site = getSiteKind();
    let gamepads = 0;
    try {
        gamepads = navigator.getGamepads ? navigator.getGamepads().filter(Boolean).length : 0;
    } catch (e) {}

    log('info', 'Avvio', {
        version: VERSION,
        site,
        url: sanitizeUrl(window.location.href),
        screen: `${screen.width}x${screen.height}@${window.devicePixelRatio}`,
        gamepads,
        language: navigator.language,
        timestamp: new Date().toISOString(),
    });

    // User-Agent effettivo, dopo le impostazioni di Better xCloud
    log('info', 'User-Agent', getUserAgentInfo());
    document.addEventListener('DOMContentLoaded', () => {
        const ua = getUserAgentInfo();
        log('info', 'User-Agent a pagina pronta', { effective: ua.effective, spoofed: ua.spoofed });
    }, { once: true });

    watchErrors();
    monitorFetch();
    monitorXhr();
    checkBetterXcloudOnSite(site);
    watchErrorPage();

    // I controlli sulle funzioni del browser aspettano il DOM
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', checkCompatibility, { once: true });
    } else {
        checkCompatibility();
    }
}
