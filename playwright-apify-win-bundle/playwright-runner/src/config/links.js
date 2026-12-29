export const MOB_OPERA_URLS = {
    'Mob Opera - Techx': 'https://dub.sh/techxmbxsmrt',
};

export const AVG_URLS = {
    'AVG - Techx': 'https://techx.short.gy/techxavg',
};

export const OPERA_GX_URLS = {
    'OperaGX - Fahmad': 'https://dub.sh/fahmadxopx',
    'OperaGX - Oliver': 'https://dub.sh/oliverxopx',
    'OperaGX - Mahal': 'https://dub.sh/mahalxopx',
    'OperaGX - Mobeen': 'https://dub.sh/mobeenxopx',
    'OperaGX - Tufayl': 'https://dub.sh/tufaylxopx',
    'OperaGX - Admax-Techx': 'https://admaxflow.com/track.php?cid=2912&pid=127&subid1=adxopx',
};

export const OPERA_URLS = {
    'Opera - Harrari': 'https://relinkz.vercel.app/harrarixsmrt',
    'Opera - AD': 'https://dub.sh/adxsmrt',
    'Opera - Mahal': 'https://dub.sh/mahalxsmrt',
    'Opera - Oliver': 'https://dub.sh/oliverxsmrt',
    'Opera - Mobeen': 'https://dub.sh/mobeenxsmrt',
    'Opera - Fahmad': 'https://dub.sh/fahmadxsmrt',
    'Opera - Peggy': 'https://dub.sh/peggyxsmrt',
    'Opera - Tufayl': 'https://dub.sh/tufaylxsmrt',
};

export const AD_MVN_URLS = {
    'Ad-MVN - F.Ahmadx': 'https://dub.sh/f.ahmadxadmvn',
    'Ad-MVN - WillDougly': 'https://dub.sh/wlmdglyxadmvn',
    'Ad-MVN - YTX': 'https://dub.sh/ytxyzxadmvn',
    'Ad-MVN - F.Mazari': 'https://dub.sh/fmazarixadmvn',
};

export const OPERA_OFG_URLS = {
    'Opera OfferGate - Ahmad': 'https://dub.sh/ahmadxofg',
};

export const AVAST1_URLS = {
    'Avast One - Ravix': 'https://fl7z.pages.dev/ravixavst1xsmrt',
};

export const ALL_URLS = {
    ...MOB_OPERA_URLS,
    ...AVG_URLS,
    ...AVAST1_URLS,
    ...OPERA_URLS,
    ...OPERA_GX_URLS,
    ...AD_MVN_URLS,
    ...OPERA_OFG_URLS,
};

export const SUFFIX_TYPES = [
    ['avst1xsmrt', 'avast1', '*avast*.exe'],
    ['avstxsmrt', 'avast', '*avast*.exe'],
    ['xadfxsmrt', 'adfxsmrt', '*.exe'],
    ['adfxsmrt', 'adfxsmrt', '*.exe'],
    ['xadmvn', 'ad_mvn', '*Opera*Setup*.exe'],
    ['xsmrt', 'opera_smart_link', '*.exe'],
    ['xopx', 'opera_gx', 'OperaGXSetup*.exe'],
    ['xopo', 'opera_one', 'OperaSetup*.exe'],
    ['xofg', 'opera_one', 'OperaSetup*.exe'],
    ['xavg', 'avg', '*avg*.exe'],
];

const SUFFIX_RE = new RegExp(`(${SUFFIX_TYPES.map((s) => s[0]).join('|')})\\d{0,3}$`);

export const EXPECTED_DEST = {
    opera_gx: ['opera.com/gx'],
    opera_one: ['opera.com'],
    opera_smart_link: ['opera.com'],
    adfxsmrt: [],
    avast: [],
    avast1: [],
    ad_mvn: ['opera.com'],
    avg: ['avg.com'],
};

export const COUNTRY_MAP = {
    USA: 'us',
    UK: 'gb',
    Canada: 'ca',
    Australia: 'au',
    Germany: 'de',
    France: 'fr',
    Brazil: 'br',
    Mexico: 'mx',
    Spain: 'es',
    Vietnam: 'vn',
    Switzerland: 'ch',
    Indonesia: 'id',
    Italy: 'it',
    Netherlands: 'nl',
    Poland: 'pl',
};

export const COUNTRY_LOCALE = {
    US: 'en-US', GB: 'en-GB', CA: 'en-CA', AU: 'en-AU', DE: 'de-DE',
    FR: 'fr-FR', BR: 'pt-BR', MX: 'es-MX', ES: 'es-ES', VN: 'vi-VN',
    CH: 'de-CH', ID: 'id-ID', IT: 'it-IT', NL: 'nl-NL', PL: 'pl-PL',
};

export const COUNTRY_TIMEZONE_POOL = {
    US: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix'],
    CA: ['America/Toronto', 'America/Vancouver', 'America/Edmonton'],
    AU: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Perth', 'Australia/Brisbane'],
    BR: ['America/Sao_Paulo', 'America/Manaus'],
    MX: ['America/Mexico_City', 'America/Tijuana'],
    ID: ['Asia/Jakarta', 'Asia/Makassar'],
    GB: ['Europe/London'],
    DE: ['Europe/Berlin'],
    FR: ['Europe/Paris'],
    ES: ['Europe/Madrid'],
    IT: ['Europe/Rome'],
    NL: ['Europe/Amsterdam'],
    PL: ['Europe/Warsaw'],
    VN: ['Asia/Ho_Chi_Minh'],
    CH: ['Europe/Zurich'],
};

export function normalizeManualUrl(raw) {
    let u = String(raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
    u = u.replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '');
    u = u.replace(/\s+/g, '');
    if (u && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(u)) {
        u = `https://${u.replace(/^\/+/, '')}`;
    }
    return u;
}

function plainUrl(u) {
    return String(u || '')
        .trim()
        .toLowerCase()
        .replace(/#.*$/, '')
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '');
}

export function knownLinkFor(url) {
    const full = plainUrl(url);
    const bare = full.replace(/\?.*$/, '');
    for (const [name, u] of Object.entries(ALL_URLS)) {
        const k = plainUrl(u);
        if (k === full || k.replace(/\?.*$/, '') === bare) return name;
    }
    return null;
}

function manualTokens(url) {
    const toks = [];
    try {
        const p = new URL(url);
        const pathParts = decodeURIComponent(p.pathname || '').split('/').filter(Boolean).reverse();
        toks.push(...pathParts.map((x) => x.toLowerCase()));
        const queryVals = [];
        for (const [, v] of p.searchParams.entries()) queryVals.push(String(v).trim().toLowerCase());
        toks.push(...queryVals.reverse());
        if (p.hash) toks.push(decodeURIComponent(p.hash).trim().toLowerCase());
    } catch {
        // ignore invalid URL parse
    }
    toks.push(String(url).replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase());
    return toks
        .map((t) => t.replace(/\.(html?|php|aspx?)$/i, '').replace(/^[-_ ]+|[-_ ]+$/g, ''))
        .filter(Boolean);
}

export function detectSuffix(url) {
    for (const tok of manualTokens(url)) {
        const m = SUFFIX_RE.exec(tok);
        if (m) {
            const found = SUFFIX_TYPES.find((s) => s[0] === m[1]);
            if (found) return found;
        }
    }
    return null;
}

export function classifyChoice(choice) {
    const url = ALL_URLS[choice];
    const hit = url ? detectSuffix(url) : null;
    if (hit && (hit[1] === 'avast' || hit[1] === 'avast1')) {
        return { softwareType: hit[1], exeFilter: hit[2] };
    }
    if (choice.startsWith('Avast')) return { softwareType: 'avast1', exeFilter: '*avast*.exe' };
    if (choice.startsWith('Mob Opera') || choice.startsWith('Opera - ')) {
        return { softwareType: 'opera_smart_link', exeFilter: '*Opera*Setup*.exe' };
    }
    if (choice.startsWith('Ad-MVN')) return { softwareType: 'ad_mvn', exeFilter: '*Opera*Setup*.exe' };
    if (choice.startsWith('Opera OfferGate')) return { softwareType: 'opera_one', exeFilter: 'OperaSetup*.exe' };
    if (choice.startsWith('OperaGX')) return { softwareType: 'opera_gx', exeFilter: 'OperaGXSetup*.exe' };
    if (choice.startsWith('OperaOne')) return { softwareType: 'opera_one', exeFilter: 'OperaSetup*.exe' };
    return { softwareType: 'avg', exeFilter: '*avg*.exe' };
}

export function resolveTarget(input) {
    const manualRaw = String(
        input.manualSoftwareUrl || input.manualUrl || input.targetUrl || input.url || ''
    ).trim();
    const rawChoice = String(input.softwareChoice || '04 Opera - Oliver');
    const softwareChoice = rawChoice.replace(/^\d+\.?\s*/, '').trim();

    if (manualRaw) {
        const targetUrl = normalizeManualUrl(manualRaw);
        const known = knownLinkFor(targetUrl);
        if (known) {
            const cls = classifyChoice(known);
            return {
                linkName: known,
                targetSource: 'manualSoftwareUrl',
                targetUrl,
                softwareType: cls.softwareType,
                exeFilter: cls.exeFilter,
                expectedDest: EXPECTED_DEST[cls.softwareType] || [],
            };
        }
        const hit = detectSuffix(targetUrl);
        const softwareType = hit ? hit[1] : 'opera_smart_link';
        const exeFilter = hit ? hit[2] : '*.exe';
        return {
            linkName: 'MANUAL',
            targetSource: 'manualSoftwareUrl',
            targetUrl,
            softwareType,
            exeFilter,
            expectedDest: EXPECTED_DEST[softwareType] || [],
        };
    }

    const targetUrl = ALL_URLS[softwareChoice] || OPERA_OFG_URLS['Opera OfferGate - Ahmad'];
    const cls = classifyChoice(softwareChoice);
    return {
        linkName: softwareChoice,
        targetSource: 'softwareChoice',
        targetUrl,
        softwareType: cls.softwareType,
        exeFilter: cls.exeFilter,
        expectedDest: EXPECTED_DEST[cls.softwareType] || [],
    };
}

export function shortSoftwareTag(choice, manualUrl = '') {
    if (manualUrl) {
        try {
            const p = new URL(manualUrl);
            const last = decodeURIComponent(p.pathname || '').replace(/\/+$/, '').split('/').pop() || '';
            const clean = last.replace(/\.(html?|php|aspx?)$/i, '').replace(/[^A-Za-z0-9_-]/g, '');
            if (clean.length >= 2) return clean.slice(0, 24);
        } catch {
            // fallback
        }
        return 'MANUAL';
    }
    const prefixMap = {
        'Mob Opera': 'MOB',
        'Opera OfferGate': 'OFG',
        'OperaGX': 'OPX',
        'OperaOne': 'OPO',
        'Ad-MVN': 'MVN',
        'AVG': 'AVG',
        'Avast': 'AVS',
        'Opera': 'OP',
    };
    for (const [k, prefix] of Object.entries(prefixMap)) {
        if (choice.startsWith(k)) {
            const name = (choice.split(' - ')[1] || '').replace(/\s+/g, '');
            return `${prefix}-${name}`;
        }
    }
    return choice.replace(/[\s-]+/g, '').slice(0, 24);
}

export function wildcardToRegex(pattern) {
    const escaped = String(pattern || '*.exe').replace(/[.+^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
}

export function applyShortLinkTags(url, shortHosts, { runId, jobNum }) {
    if (!url) return url;
    try {
        const cleanBase = url.split('#')[0];
        const parsed = new URL(cleanBase);
        const host = parsed.host.toLowerCase();
        const hosts = (shortHosts || []).map((h) => String(h).trim().toLowerCase()).filter(Boolean);
        const isShort = hosts.length ? hosts.includes(host) : parsed.searchParams.has('rid');
        if (!isShort) return url;

        parsed.searchParams.delete('rid');
        parsed.searchParams.delete('job');
        parsed.searchParams.delete('gr');
        if (runId) parsed.searchParams.set('rid', String(runId));
        if (jobNum) parsed.searchParams.set('job', String(jobNum));
        parsed.searchParams.set('gr', String(runId || 'apify'));
        return parsed.toString();
    } catch {
        return url;
    }
}

export const COOKIE_CONSENT_KEYWORDS = [
    'accept all', 'accept cookies', 'allow all', 'accept selection',
    'i accept', 'agree', 'i agree', 'ok', 'accept',
    'accepter tout', 'tout accepter', "j'accepte", 'accepter',
    'aceitar tudo', 'aceitar todos', 'aceitar', 'concordar',
    'alle akzeptieren', 'akzeptieren', 'zustimmen',
    'aceptar todo', 'aceptar todos', 'aceptar', 'de acuerdo',
    'accetta tutto', 'accetta tutti', 'accetta',
    'alles accepteren', 'accepteren', 'akkoord',
    'zaakceptuj wszystko', 'zaakceptuj', 'zgadzam sie',
    'chap nhan tat ca', 'chap nhan', 'dong y',
    'terima semua', 'terima', 'setuju',
];

export const DOWNLOAD_BUTTON_KEYWORDS = [
    'download', 'download now', 'download free', 'download opera', 'download avg',
    'download opera gx', 'download opera one', 'download avast', 'download free antivirus',
    'get opera', 'get avg', 'get avast', 'get it', 'get it now', 'get free', 'get the app',
    'free download', 'try opera', 'try now', 'try free',
    'install', 'install now', 'install free', 'install it', 'start download',
    'grab', 'grab it', 'save file', 'save now',
    'baixar', 'baixar agora', 'instalar', 'obter',
    'descargar', 'descargar ahora', 'obtener',
    'telecharger', 'telecharger maintenant', 'installer', 'obtenir',
    'herunterladen', 'jetzt herunterladen', 'installieren',
    'scarica', 'scarica ora', 'installa',
    'downloaden', 'installeren',
    'pobierz', 'pobierz teraz', 'zainstaluj',
    'tai xuong', 'tai ve', 'cai dat',
    'unduh', 'unduh sekarang', 'pasang',
];

export const CONTINUE_TO_FILE_KEYWORDS = [
    'continue to your file', 'continue to file', 'continue to your',
    'continue to download', 'go to your file', 'get your file',
    'continuar al archivo', 'continuar para o arquivo',
    'weiter zur datei', 'continuer vers votre fichier',
    'continua al tuo file', 'doorgaan naar je bestand',
    'continue to your file ->', 'continue to your file →',
];

export const ADFX_UNLOCK_COUNTDOWN_KEYWORDS = [
    'your file unlocks', 'file unlocks in', 'unlocks in',
    'please wait', 'wait a few seconds', 'seconds remaining',
    'disponible dans', 'disponible en', 'freigeschaltet',
];

export const ADFX_GATE_HOST_FRAGMENTS = [
    'adfoc.us', 'adfoc', 'adf.ly', 'j.gs', 'q.gs', 'bc.vc',
];

export const GATE_HOST_FRAGMENTS = [
    'singingfiles', 'show.php', 'dub.sh', 'relink', 'short.gy',
    'pages.dev', 'vercel.app', 'bit.ly', 'cutt.ly', 'adf.ly', 'adfoc',
];

export const EXTENSION_INSTALL_KEYWORDS = [
    'add to chrome', 'add to edge', 'add to browser', 'add extension',
    'add to opera', 'add to firefox', 'install extension',
    'get the extension', 'add it', 'from chrome web store',
];

export const EXTENSION_CONFIRM_KEYWORDS = [
    'add extension', 'add to chrome', 'install', 'confirm',
    'add', 'ok', 'yes', 'allow', 'turn on',
];

export const DOWNLOAD_CONFIRM_URL_FRAGMENTS = [
    'opera.com/computer/thanks',
    'opera.com/computer/download',
    'opera.com/gx/thanks',
    'opera.com/gx/download',
    '/computer/thanks',
    '/gx/thanks',
    'thanks-for-downloading',
    'download.opera.com',
    'net.geo.opera.com',
    'get.geo.opera.com',
    'download-opera',
];

export const AVAST_COOKIE_OK = [
    'ok', 'accept all', 'accept all cookies', 'accept cookies', 'allow all', 'allow all cookies', 'i agree', 'agree', 'accept',
    'accepter tout', 'tout accepter', "j'accepte", 'accepter', 'aceitar tudo', 'aceitar todos', 'aceitar',
    'alle akzeptieren', 'akzeptieren', 'zustimmen', 'aceptar todo', 'aceptar todas', 'aceptar',
    'accetta tutto', 'accetta tutti', 'accetta', 'alles accepteren', 'accepteren', 'akkoord',
    'zaakceptuj wszystko', 'zaakceptuj', 'zgadzam sie', 'tumunu kabul et', 'kabul et',
    'terima semua', 'terima', 'setuju', 'chap nhan tat ca', 'chap nhan',
    'принять все', 'принять', 'согласен', 'прийняти все', 'прийняти',
    '全部接受', '接受全部', '接受', '同意', 'すべて同意', '同意する', '承諾', '모두 수락', '수락', '동의',
];

export const AVAST_COOKIE_NEG = [
    'reject', 'refuse', 'decline', 'deny', 'manage', 'settings', 'customize', 'customise', 'preferences',
    'policy', 'necessary only', 'rejeter', 'refuser', 'gerer', 'parametres', 'ablehnen', 'einstellungen',
    'verwalten', 'rechazar', 'gestionar', 'configurar', 'rejeitar', 'recusar', 'gerenciar',
    'rifiuta', 'gestisci', 'afwijzen', 'beheren', 'odrzuc', 'zarzadzaj', 'reddet', 'yonet',
    'tolak', 'kelola', 'tu choi', 'quan ly', 'отклонить', 'управлять', 'настройки', '拒绝', '拒否', '거부',
];

export const AVAST_FREE_DL_KW = [
    'free download', 'download free antivirus', 'download avast free antivirus', 'download free', 'download now',
    'get avast free antivirus', 'get it free', 'download',
    'telechargement gratuit', 'telecharger gratuitement', 'telecharger',
    'kostenloser download', 'kostenlos herunterladen', 'herunterladen',
    'descarga gratuita', 'descargar gratis', 'descargar',
    'download gratis', 'download gratuito', 'baixar gratis', 'baixar',
    'scarica gratis', 'scarica', 'gratis downloaden', 'downloaden',
    'pobierz za darmo', 'pobierz', 'ucretsiz indir', 'indir',
    'unduh gratis', 'unduh', 'tai xuong mien phi', 'tai xuong',
    'скачать бесплатно', 'скачать', 'завантажити безкоштовно', 'завантажити',
    '免费下载', '下载', '無料ダウンロード', 'ダウンロード', '무료 다운로드', '다운로드',
];

export const AVAST_DL_NEG = [
    'buy', 'premium', 'upgrade', 'pricing', 'price', 'subscribe', 'compare',
    'acheter', 'kaufen', 'comprar', 'comprare', 'kopen', 'kup', 'satin al',
    'купить', '购买', '購入', '구매',
    'mac', 'android', 'ios', 'iphone', 'ipad', 'mobile', 'extension', 'business', 'vpn', 'cleanup', 'browser',
];

export const AVAST_CLICKHERE_KW = [
    'click here', 'cliquez ici', 'hier klicken', 'klicken sie hier',
    'haz clic aqui', 'haga clic aqui', 'clique aqui', 'clicca qui', 'klik hier',
    'kliknij tutaj', 'buraya tiklayin', 'klik di sini', 'bam vao day',
    'нажмите здесь', 'натисніть тут', '点击此处', '点此', 'ここをクリック', '여기를 클릭',
];

export const SAFE_SURF_KEYWORDS = [
    'about', 'features', 'overview', 'product', 'learn more', 'explore',
    'details', 'specs', 'guide', 'faq', 'help', 'support', 'community',
    'read more', 'compare', 'more', 'security', 'privacy', 'terms',
    'blog', 'news', 'updates', 'menu', 'documentation', 'resources',
    'why us', 'how it works', 'preview', 'highlights', 'changelog',
];

export const DANGEROUS_CLICK_KEYWORDS = [
    'download', 'install', 'get opera', 'get avg', 'setup', '.exe', '.msi',
    '.zip', '.dmg', 'buy', 'purchase', 'order', 'checkout', 'close', 'exit',
    'quit', 'sign out', 'logout', 'delete', 'remove',
];
