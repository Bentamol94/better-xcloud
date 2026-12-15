/* GTA 6 Diagnostic v0.5
 *
 * Solo diagnostica: legge informazioni e le scrive nella console.
 * Non modifica richieste o risposte e non invia dati da nessuna parte.
 * Non registra mai intestazioni, corpi delle richieste, cookie o parametri degli URL.
 */

const VERSION = '0.7';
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
        return url.host + path.replace(/gt\([^)]*\)/gi, 'gt([redatto])');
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

// ---------- Pagine e servizi di autenticazione: esclusi ----------

const AUTH_HOST = /(^|\.)(auth\.xboxlive\.com|login\.live\.com|login\.microsoftonline\.com|login\.microsoft\.com|account\.live\.com|account\.microsoft\.com|sisu\.xboxlive\.com)$/i;
const AUTH_PATH = /(\/auth(\/|$)|\/oauth|\/token(\/|$)|\/msa(\/|$)|\/login|\/signin|\/logout|\/migration\/)/i;

function isAuthUrl(sanitized: string): boolean {
    const slash = sanitized.indexOf('/');
    const host = slash === -1 ? sanitized : sanitized.substring(0, slash);
    const path = slash === -1 ? '/' : sanitized.substring(slash);
    return AUTH_HOST.test(host) || AUTH_PATH.test(path);
}

function isAuthPage(): boolean {
    return isAuthUrl(window.location.host + window.location.pathname);
}

// Servizi Xbox di cui leggiamo le risposte (solo i campi che servono)
const XBOX_SERVICE = /(xboxlive\.com|gamepass\.com|xboxservices\.com|displaycatalog\.mp\.microsoft\.com|^play\.xbox\.com\/api|^www\.xbox\.com\/[^/]*\/?api)/i;

function isXboxService(sanitized: string): boolean {
    return XBOX_SERVICE.test(sanitized) && !isAuthUrl(sanitized);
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
    if (!isInteresting(url) || isAuthUrl(url)) {
        return;
    }

    const ms = Math.round(performance.now() - startTime);
    const bucket = status === 0 ? 'rete' : `${Math.floor(status / 100)}xx`;
    statusCounts[bucket] = (statusCounts[bucket] || 0) + 1;

    if (status === 0) {
        log('warn', 'HTTP errore di rete', { method, url, ms });
    } else if (status >= 400) {
        log('warn', `HTTP ${status}`, { method, url, ms });
    } else if (isXboxService(url)) {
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

// ---------- Risposte dei servizi Xbox e disponibilità dei giochi ----------

const MAX_JSON_BYTES = 3 * 1024 * 1024;
const GAME_NAME = /^(Among Us|Grand Theft Auto (VI|6)(: Ultimate Edition)?|GTA (VI|6))$/i;
const TITLE_KEY = /^(title|name|productTitle|localizedTitle|shortTitle|productName|ProductTitle)$/i;
const AVAILABILITY_KEY = /(cloud|stream|avail|eligib|platform|device|entitle|allowed|playable|support|xcloud|gamepass|state|reason|restrict|block|purchas|owned)/i;
const ERROR_KEY = /^(code|errorCode|error_code|errorType|message|errorMessage|reason|status|statusCode|description|title|errorName)$/i;
const loggedGames = new Set<string>();

function smallValue(value: any): any {
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
        return value;
    }
    if (typeof value === 'string') {
        return value.length > 120 ? value.substring(0, 120) + '…' : value;
    }
    if (Array.isArray(value)) {
        const items = value.slice(0, 8).map(v => (typeof v === 'object' && v !== null) ? '{…}' : smallValue(v));
        return value.length > 8 ? [...items, `+${value.length - 8}`] : items;
    }
    if (typeof value === 'object') {
        return '{' + Object.keys(value).slice(0, 10).join(',') + '}';
    }
    return undefined;
}

function pickFields(obj: any, keyPattern: RegExp, depth = 0, out: Record<string, any> = {}, prefix = ''): Record<string, any> {
    if (!obj || typeof obj !== 'object' || depth > 2) {
        return out;
    }
    for (const key of Object.keys(obj)) {
        const value = obj[key];
        const name = prefix ? `${prefix}.${key}` : key;
        if (keyPattern.test(key)) {
            out[name] = smallValue(value);
        } else if (value && typeof value === 'object' && !Array.isArray(value)) {
            pickFields(value, keyPattern, depth + 1, out, name);
        }
        if (Object.keys(out).length >= 25) {
            break;
        }
    }
    return out;
}



function readCloudMetadata(product: any) {
    const found: any[] = [];
    let visited = 0;

    const allowed = [
        'cloudId',
        'supportedInputs',
        'programs',
        'restrictedToDeviceTypes'
    ];

    const safe = (v: any, depth = 0): any => {
        if (v === null ||
            typeof v === 'boolean' ||
            typeof v === 'number') return v;

        if (typeof v === 'string') {
            return /^[a-zA-Z0-9 _.-]{1,80}$/.test(v)
                ? v : '[omesso]';
        }

        if (Array.isArray(v) && depth < 3) {
            return v.slice(0, 20)
                .map(x => safe(x, depth + 1));
        }

        return smallValue(v);
    };

    const walk = (node: any, depth: number) => {
        if (!node || typeof node !== 'object' ||
            depth > 8 || ++visited > 10000 ||
            found.length >= 5) return;

        for (const [key, value] of Object.entries(node)) {
            if (key.toLowerCase() === 'xcloud' &&
                value && typeof value === 'object') {

                const metadata: Record<string, any> = {};

                for (const field of allowed) {
                    if (Object.prototype.hasOwnProperty.call(value, field)) {
                        metadata[field] = safe((value as any)[field]);
                    }
                }

                found.push(metadata);
            } else if (value && typeof value === 'object') {
                walk(value, depth + 1);
            }
        }
    };

    walk(product, 0);
    return found.length ? found : null;
}

function findGames(data: any, url: string) {
    let visited = 0;
    const idOf = (n: any) => n && typeof n === 'object' && !Array.isArray(n)
        ? (n.ProductId || n.productId || n.titleId || n.TitleId || n.StoreId || n.storeId || '')
        : '';
    const walk = (node: any, depth: number, owner: any) => {
        if (!node || typeof node !== 'object' || depth > 8 || visited > 30000) {
            return;
        }
        visited++;

        if (Array.isArray(node)) {
            for (const item of node) {
                walk(item, depth + 1, owner);
            }
            return;
        }

        // Il prodotto a cui appartiene il titolo trovato
        if (idOf(node)) {
            owner = node;
        }

        let match = '';
        for (const key of Object.keys(node)) {
            const value = node[key];
            if (TITLE_KEY.test(key) && typeof value === 'string' && GAME_NAME.test(value)) {
                match = value;
                break;
            }
        }

        if (match) {
            const product = owner || node;
            const id = idOf(product);
            const cloud = readCloudMetadata(product);
            const signature = `${url}|${id}|${match}|${JSON.stringify(cloud)}`;
            if (!loggedGames.has(signature)) {
                loggedGames.add(signature);
                log('info', 'Disponibilità gioco', {
                    game: match,
                    id: id ? String(id) : undefined,
                    endpoint: url,
                    cloud,
                });
            }
        }

        for (const key of Object.keys(node)) {
            const value = node[key];
            if (value && typeof value === 'object') {
                walk(value, depth + 1, owner);
            }
        }
    };
    walk(data, 0, null);
}

export function analyzeXboxJson(url: string, status: number, data: any) {
    if (!data || typeof data !== 'object') {
        return;
    }

    // Errori dei servizi Xbox: solo i campi che spiegano l'errore
    if (status >= 400) {
        log('warn', `Servizio Xbox ${status}`, { url, error: pickFields(data, ERROR_KEY) });
    }

    // Avvio di una sessione di gioco (cloud o Remote Play)
    if (/\/sessions\/(cloud|home)\//i.test(url)) {
        log('info', 'Sessione di gioco', { url, status, info: pickFields(data, /^(state|errorDetails|code|message|reason|waitTime|estimatedTotalWaitTimeInSeconds|queuePosition)$/i) });
    }

    // Elenco dei giochi disponibili in cloud
    if (/\/v\d\/titles/i.test(url)) {
        const results = Array.isArray(data.results) ? data.results : null;
        log('info', 'Elenco giochi cloud', { url, status, count: results ? results.length : undefined });
    }


    if (/\/v2\/titles$/i.test(url) &&
        Array.isArray(data.results)) {

        const titles = data.results.slice(0, 10).map((item: any) => ({
            productId: smallValue(item.productId || item.ProductId),
            titleId: smallValue(item.titleId || item.TitleId),
            cloud: readCloudMetadata(item),
        }));

        log('info', 'Dettagli titoli cloud', {
            count: data.results.length,
            titles,
        });
    }

    findGames(data, url);
}

function inspectFetchResponse(rawUrl: string, response: Response) {
    const url = sanitizeUrl(rawUrl);
    if (!isXboxService(url)) {
        return;
    }
    const type = response.headers.get('content-type') || '';
    const length = parseInt(response.headers.get('content-length') || '0');
    if (!type.includes('json') || length > MAX_JSON_BYTES) {
        return;
    }
    try {
        response.clone().json()
            .then(data => analyzeXboxJson(url, response.status, data))
            .catch(() => {});
    } catch (e) {}
}

function inspectXhrResponse(xhr: XMLHttpRequest, rawUrl: string) {
    const url = sanitizeUrl(rawUrl);
    if (!isXboxService(url)) {
        return;
    }
    try {
        const type = xhr.getResponseHeader('content-type') || '';
        if (!type.includes('json')) {
            return;
        }
        let data: any = null;
        if (xhr.responseType === 'json') {
            data = xhr.response;
        } else if (xhr.responseType === '' || xhr.responseType === 'text') {
            if (xhr.responseText.length > MAX_JSON_BYTES) {
                return;
            }
            data = JSON.parse(xhr.responseText);
        }
        analyzeXboxJson(url, xhr.status, data);
    } catch (e) {}
}


function logCloudSession(
    method: string,
    rawUrl: string,
    status: number,
    start: number
) {
    try {
        if (isAuthPage()) return;

        const u = new URL(rawUrl, location.href);
        const host = u.hostname;

        if (!/(^|\.)(xboxlive\.com|xbox\.com|xboxservices\.com)$/i.test(host)) return;

        const path = u.pathname.toLowerCase();

        if (!path.includes('/sessions/')) return;

        const phase =
            path.endsWith('/play') ? 'launch' :
            path.endsWith('/configuration') ? 'configuration' :
            path.endsWith('/ice') ? 'ice' :
            path.endsWith('/state') ? 'state' :
            path.endsWith('/connect') ? 'connect' :
            'session';

        console.info(
            '[GTA6 Diagnostic] CLOUD SESSION',
            JSON.stringify({
                host,
                phase,
                method,
                status,
                durationMs: Math.round(
                    performance.now() - start
                )
            })
        );
    } catch {}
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
            response => {
                recordResponse(method.toUpperCase(), url, response.status, start);
                logCloudSession(method.toUpperCase(), url, response.status, start);
                inspectFetchResponse(url, response);
            },
            () => {
                recordResponse(method.toUpperCase(), url, 0, start);
                logCloudSession(method.toUpperCase(), url, 0, start);
            },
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
                logCloudSession(info.method, info.url, this.status, info.start);
                inspectXhrResponse(this, info.url);
            }, { once: true });
        }
        return nativeSend.apply(this, args);
    };
}

// ---------- Errori ----------

// Pila delle chiamate: indirizzi ridotti a dominio e percorso, massimo 5 righe
function cleanStack(stack: string): string {
    return String(stack)
        .split('\n')
        .slice(0, 6)
        .map(line => line.replace(/https?:\/\/[^\s)]+/g, m => sanitizeUrl(m.replace(/:\d+:\d+$/, ''))).trim())
        .join(' | ');
}

function watchErrors() {
    window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
        const reason: any = e.reason;
        log('warn', 'Promise rifiutata: ' + String(reason && (reason.message || reason) || 'sconosciuto'), {
            stack: reason && reason.stack ? cleanStack(reason.stack) : undefined,
        });
    });

    window.addEventListener('error', (e: ErrorEvent) => {
        log('warn', `Errore: ${e.message}`, {
            file: sanitizeUrl(e.filename),
            line: e.lineno,
            stack: e.error && e.error.stack ? cleanStack(e.error.stack) : undefined,
        });
    });

    document.addEventListener('securitypolicyviolation', (e: SecurityPolicyViolationEvent) => {
        log('warn', 'Compatibilità: bloccato dalla CSP del sito', {
            directive: e.violatedDirective,
            blocked: sanitizeUrl(e.blockedURI),
        });
    });
}

// ---------- Navigazione nel sito (il sito nuovo cambia pagina senza ricaricare) ----------

function watchNavigation() {
    let lastPath = window.location.host + window.location.pathname;
    const check = (how: string) => {
        const now = window.location.host + window.location.pathname;
        if (now !== lastPath) {
            lastPath = now;
            log('info', 'Navigazione', { how, url: sanitizeUrl(window.location.href) });
        }
    };

    for (const method of ['pushState', 'replaceState'] as const) {
        const original = history[method];
        history[method] = function(this: History, ...args: any[]) {
            const result = original.apply(this, args as any);
            window.setTimeout(() => check(method), 0);
            return result;
        } as any;
    }
    window.addEventListener('popstate', () => check('popstate'));
}

// ---------- Avvio ----------

let started = false;

export function startGta6Diagnostic() {
    if (started) {
        return;
    }
    started = true;

    const site = getSiteKind();

    // Nelle pagine di accesso non registriamo nulla
    if (isAuthPage()) {
        console.info(`${TAG} Pagina di accesso: diagnostica in pausa`);
        return;
    }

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
    watchNavigation();
    watchErrorPage();

    // I controlli sulle funzioni del browser aspettano il DOM
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', checkCompatibility, { once: true });
    } else {
        checkCompatibility();
    }
}
