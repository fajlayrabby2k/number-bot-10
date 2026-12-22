// ============================================================================
// Telegram SMS/OTP Bot — Single-File Cloudflare Pages (_worker.js) + D1
// Zero npm dependencies. Ready for direct GitHub -> Cloudflare Pages deploy.
// ============================================================================

// ============ 1. CONFIGURATION & CONSTANTS ============
const USD_TO_BDT = 128.0;
const NUMBERS_PER_REQUEST = 2;
const NUMBER_VALIDITY_SECONDS = 1800;
function getHoldSeconds(walletConfig) {
  const m = Number(walletConfig?.number_hold_minutes);
  return (!isNaN(m) && m >= 1) ? Math.round(m * 60) : NUMBER_VALIDITY_SECONDS;
}
function getUsdRate(walletConfig) {
  const r = Number(walletConfig?.usd_to_bdt_rate || USD_TO_BDT);
  return (!isNaN(r) && r > 0) ? r : USD_TO_BDT;
}
function isDualCurrencyEnabled(walletConfig = null) {
  if (walletConfig && walletConfig.dual_currency_enabled !== undefined) return walletConfig.dual_currency_enabled !== false;
  return globalThis._dualCurrencyEnabled !== false;
}
function getUserCurrency(user, walletConfig) {
  if (!isDualCurrencyEnabled(walletConfig)) return "BDT";
  const uc = String(user?.currency || walletConfig?.default_currency || "BDT").toUpperCase();
  return uc === "USD" ? "USD" : "BDT";
}
function fmtCurrency(bdtAmt, currency = "BDT", walletConfig = {}, opts = {}) {
  const n = Number(bdtAmt || 0);
  const cur = String(currency || "BDT").toUpperCase() === "USD" ? "USD" : "BDT";
  if (cur === "USD") {
    const usd = n / getUsdRate(walletConfig);
    const abs = Math.abs(usd);
    const dec = opts.decimals !== undefined ? opts.decimals : (abs > 0 && abs < 0.01 ? 4 : (abs > 0 && abs < 0.1 ? 3 : 2));
    return `$${usd.toFixed(dec)}${opts.code ? " USD" : ""}`;
  }
  const dec = opts.decimals !== undefined ? opts.decimals : 2;
  return `৳${n.toFixed(dec)}${opts.code ? " BDT" : ""}`;
}
function fmtDualCurrency(bdtAmt, currency = "BDT", walletConfig = {}) {
  if (!isDualCurrencyEnabled(walletConfig)) {
    return `<b>${fmtCurrency(bdtAmt, "BDT", walletConfig, { code: true })}</b>`;
  }
  const cur = String(currency || "BDT").toUpperCase() === "USD" ? "USD" : "BDT";
  const other = cur === "USD" ? "BDT" : "USD";
  return `<b>${fmtCurrency(bdtAmt, cur, walletConfig, { code: true })}</b> (<code>${fmtCurrency(bdtAmt, other, walletConfig)}</code>)`;
}
const DEFAULT_REQUIRED_CHANNELS = [];

const ADMIN_PERMISSIONS = {
  numbers: "📱 Add/Remove Numbers",
  otp_inbox: "📥 OTP Inbox & API",
  wallet: "💰 Wallet & Rates",
  withdraw: "💳 Withdraw Requests",
  filter: "🛡️ Number Filter",
  stats: "📊 Stats & Live Traffic",
  broadcast: "📢 Broadcast & Channels",
  platforms: "🌐 Platform & Providers",
  control: "⚙️ System & Backup",
};

const OTP_PATTERNS = [
  /(?:Your Code|Code|OTP|Codigo|verification|OTP Code|Pin|Secret Code)\s*(?:➡️|:|\s|is)\s*([\d\s-]{3,8})/i,
  /G-([\d]{4,8}) is your Google verification code/i,
  /#\s*([\d]{4,8})\s*is your Facebook code/i,
  /Your WhatsApp(?: Business)? code\s*([\d\s-]{3,8})/i,
  /code is\s*[:\s]*(\d{3,8})/i,
  /code:\s*(\d{3,8})/i,
  /otp:\s*(\d{3,8})/i,
  /\b(\d{3}[-\s]\d{3,4})\b/i,
  /\b(\d{4,8})\b/i,
];

const NUMBER_PATTERNS = [
  /(?:Number|Mobile|Phone|Tel|To|Acc|Account|📱|☎️|📞)\s*[:\s]*(\+?[\d•*xX⁕\s-]{6,})/i,
  /(\+?\d{1,4}[\s.\-]?\(?\d{2,4}\)?[\s.\-]?\d{3,4}[\s.\-]?\d{3,5})/,
  /(\+?[\d]{2,}[*xX•⁕\s.\-]{2,}[\d]{2,})/,
  /(\b[\d]*[*xX•⁕]+[\d]{3,}\b|\b\d{10,}\b)/i,
  /(\d{3,}[*xX•⁕]+\d{3,})/i,
  /(\b\d{9,16}\b)/,
  /(\+?\d{8,16})/,
];

const COUNTRY_MAP = {
  "1": "🇺🇸 USA / Canada", "7": "🇷🇺 Russia / Kazakhstan", "20": "🇪🇬 Egypt", "27": "🇿🇦 South Africa",
  "30": "🇬🇷 Greece", "31": "🇳🇱 Netherlands", "32": "🇧🇪 Belgium", "33": "🇫🇷 France", "34": "🇪🇸 Spain",
  "36": "🇭🇺 Hungary", "39": "🇮🇹 Italy", "40": "🇷🇴 Romania", "41": "🇨🇭 Switzerland", "43": "🇦🇹 Austria",
  "44": "🇬🇧 United Kingdom", "45": "🇩🇰 Denmark", "46": "🇸🇪 Sweden", "47": "🇳🇴 Norway", "48": "🇵🇱 Poland",
  "49": "🇩🇪 Germany", "51": "🇵🇪 Peru", "52": "🇲🇽 Mexico", "53": "🇨🇺 Cuba", "54": "🇦🇷 Argentina",
  "55": "🇧🇷 Brazil", "56": "🇨🇱 Chile", "57": "🇨🇴 Colombia", "58": "🇻🇪 Venezuela", "60": "🇲🇾 Malaysia",
  "61": "🇦🇺 Australia", "62": "🇮🇩 Indonesia", "63": "🇵🇭 Philippines", "64": "🇳🇿 New Zealand", "65": "🇸🇬 Singapore",
  "66": "🇹🇭 Thailand", "81": "🇯🇵 Japan", "82": "🇰🇷 South Korea", "84": "🇻🇳 Vietnam", "86": "🇨🇳 China",
  "90": "🇹🇷 Turkey", "91": "🇮🇳 India", "92": "🇵🇰 Pakistan", "93": "🇦🇫 Afghanistan", "94": "🇱🇰 Sri Lanka",
  "95": "🇲🇲 Myanmar", "98": "🇮🇷 Iran", "211": "🇸🇸 South Sudan", "212": "🇲🇦 Morocco", "213": "🇩🇿 Algeria",
  "216": "🇹🇳 Tunisia", "218": "🇱🇾 Libya", "220": "🇬🇲 Gambia", "221": "🇸🇳 Senegal", "222": "🇲🇷 Mauritania",
  "223": "🇲🇱 Mali", "224": "🇬🇳 Guinea", "225": "🇨🇮 Ivory Coast", "226": "🇧🇫 Burkina Faso", "227": "🇳🇪 Niger",
  "228": "🇹🇬 Togo", "229": "🇧🇯 Benin", "230": "🇲🇺 Mauritius", "231": "🇱🇷 Liberia", "232": "🇸🇱 Sierra Leone",
  "233": "🇬🇭 Ghana", "234": "🇳🇬 Nigeria", "235": "🇹🇩 Chad", "236": "🇨🇫 Central African Republic",
  "237": "🇨🇲 Cameroon", "238": "🇨🇻 Cape Verde", "239": "🇸🇹 Sao Tome & Principe", "240": "🇬🇶 Equatorial Guinea",
  "241": "🇬🇦 Gabon", "242": "🇨🇬 Congo", "243": "🇨🇩 DR Congo", "244": "🇦🇴 Angola", "245": "🇬🇼 Guinea-Bissau",
  "246": "🇮🇴 British Indian Ocean Territory", "248": "🇸🇨 Seychelles", "249": "🇸🇩 Sudan", "250": "🇷🇼 Rwanda",
  "251": "🇪🇹 Ethiopia", "252": "🇸🇴 Somalia", "253": "🇩🇯 Djibouti", "254": "🇰🇪 Kenya", "255": "🇹🇿 Tanzania",
  "256": "🇺🇬 Uganda", "257": "🇧🇮 Burundi", "258": "🇲🇿 Mozambique", "260": "🇿🇲 Zambia", "261": "🇲🇬 Madagascar",
  "262": "🇷🇪 Reunion", "263": "🇿🇼 Zimbabwe", "264": "🇳🇦 Namibia", "265": "🇲🇼 Malawi", "266": "🇱🇸 Lesotho",
  "267": "🇧🇼 Botswana", "268": "🇸🇿 Eswatini", "269": "🇰🇲 Comoros", "290": "🇸🇭 Saint Helena", "291": "🇪🇷 Eritrea",
  "297": "🇦🇼 Aruba", "298": "🇫🇴 Faroe Islands", "299": "🇬🇱 Greenland", "350": "🇬🇮 Gibraltar", "351": "🇵🇹 Portugal",
  "352": "🇱🇺 Luxembourg", "353": "🇮🇪 Ireland", "354": "🇮🇸 Iceland", "355": "🇦🇱 Albania", "356": "🇲🇹 Malta",
  "357": "🇨🇾 Cyprus", "358": "🇫🇮 Finland", "359": "🇧🇬 Bulgaria", "370": "🇱🇹 Lithuania", "371": "🇱🇻 Latvia",
  "372": "🇪🇪 Estonia", "373": "🇲🇩 Moldova", "374": "🇦🇲 Armenia", "375": "🇧🇾 Belarus", "376": "🇦🇩 Andorra",
  "377": "🇲🇨 Monaco", "378": "🇸🇲 San Marino", "379": "🇻🇦 Vatican City", "380": "🇺🇦 Ukraine", "381": "🇷🇸 Serbia",
  "382": "🇲🇪 Montenegro", "383": "🇽🇰 Kosovo", "385": "🇭🇷 Croatia", "386": "🇸🇮 Slovenia",
  "387": "🇧🇦 Bosnia & Herzegovina", "389": "🇲🇰 North Macedonia", "420": "🇨🇿 Czech Republic", "421": "🇸🇰 Slovakia",
  "423": "🇱🇮 Liechtenstein", "500": "🇫🇰 Falkland Islands", "501": "🇧🇿 Belize", "502": "🇬🇹 Guatemala",
  "503": "🇸🇻 El Salvador", "504": "🇭🇳 Honduras", "505": "🇳🇮 Nicaragua", "506": "🇨🇷 Costa Rica", "507": "🇵🇦 Panama",
  "508": "🇵🇲 Saint Pierre & Miquelon", "509": "🇭🇹 Haiti", "590": "🇬🇵 Guadeloupe", "591": "🇧🇴 Bolivia",
  "592": "🇬🇾 Guyana", "593": "🇪🇨 Ecuador", "594": "🇬🇫 French Guiana", "595": "🇵🇾 Paraguay", "596": "🇲🇶 Martinique",
  "597": "🇸🇷 Suriname", "598": "🇺🇾 Uruguay", "599": "🇨🇼 Curacao", "670": "🇹🇱 Timor-Leste", "672": "🇦🇶 Antarctica",
  "673": "🇧🇳 Brunei", "674": "🇳🇷 Nauru", "675": "🇵🇬 Papua New Guinea", "676": "🇹🇴 Tonga", "677": "🇸🇧 Solomon Islands",
  "678": "🇻🇺 Vanuatu", "679": "🇫🇯 Fiji", "680": "🇵🇼 Palau", "681": "🇼🇫 Wallis & Futuna", "682": "🇨🇰 Cook Islands",
  "683": "🇳🇺 Niue", "685": "🇼🇸 Samoa", "686": "🇰🇮 Kiribati", "687": "🇳🇨 New Caledonia", "688": "🇹🇻 Tuvalu",
  "689": "🇵🇫 French Polynesia", "690": "🇹🇰 Tokelau", "691": "🇫🇲 Micronesia", "692": "🇲🇭 Marshall Islands",
  "850": "🇰🇵 North Korea", "852": "🇭🇰 Hong Kong", "853": "🇲🇴 Macau", "855": "🇰🇭 Cambodia", "856": "🇱🇦 Laos",
  "870": "📡 Satellite", "880": "🇧🇩 Bangladesh", "886": "🇹🇼 Taiwan", "960": "🇲🇻 Maldives", "961": "🇱🇧 Lebanon",
  "962": "🇯🇴 Jordan", "963": "🇸🇾 Syria", "964": "🇮🇶 Iraq", "965": "🇰🇼 Kuwait", "966": "🇸🇦 Saudi Arabia",
  "967": "🇾🇪 Yemen", "968": "🇴🇲 Oman", "970": "🇵🇸 Palestine", "971": "🇦🇪 UAE", "972": "🇮🇱 Israel",
  "973": "🇧🇭 Bahrain", "974": "🇶🇦 Qatar", "975": "🇧🇹 Bhutan", "976": "🇲🇳 Mongolia", "977": "🇳🇵 Nepal",
  "992": "🇹🇯 Tajikistan", "993": "🇹🇲 Turkmenistan", "994": "🇦🇿 Azerbaijan", "995": "🇬🇪 Georgia",
  "996": "🇰🇬 Kyrgyzstan", "998": "🇺🇿 Uzbekistan",
  "247": "🇦🇨 Ascension Island", "6723": "🇳🇫 Norfolk Island",
  "1242": "🇧🇸 Bahamas", "1246": "🇧🇧 Barbados", "1264": "🇦🇮 Anguilla", "1268": "🇦🇬 Antigua & Barbuda",
  "1284": "🇻🇬 British Virgin Islands", "1340": "🇻🇮 US Virgin Islands", "1345": "🇰🇾 Cayman Islands",
  "1441": "🇧🇲 Bermuda", "1473": "🇬🇩 Grenada", "1649": "🇹🇨 Turks & Caicos", "1664": "🇲🇸 Montserrat",
  "1670": "🇲🇵 Northern Mariana Islands", "1671": "🇬🇺 Guam", "1684": "🇦🇸 American Samoa",
  "1721": "🇸🇽 Sint Maarten", "1758": "🇱🇨 Saint Lucia", "1767": "🇩🇲 Dominica",
  "1784": "🇻🇨 Saint Vincent", "1787": "🇵🇷 Puerto Rico", "1809": "🇩🇴 Dominican Republic",
  "1868": "🇹🇹 Trinidad & Tobago", "1869": "🇰🇳 Saint Kitts & Nevis", "1876": "🇯🇲 Jamaica",
};
const BASE_WORLD_CODES = Object.freeze(new Set(Object.keys(COUNTRY_MAP)));

const CUSTOM_EMOJIS = {
  home: "5465226866321268133", shield: "5352888345972187597", link: "6307644762530782800",
  lightning: "4990225396306805545", diamond: "5328098344495490329", chart: "6084477132254218612",
  check: "6003547523057194167", heart: "5215286931067251318", package: "4990298741463319592",
  folder: "5433653135799228968", plus: "5226945370684140473", trash: "5231339530249845638",
  cross: "5231339530249845638", edit: "6301092489273018328", warning: "5352888345972187597",
  user: "5372926953978341366", phone: "5407025283456835913", fire: "4990225396306805545",
  megaphone: "6239911547724895865", get_number: "5332531536723984111", live_system: "6001546944470587024",
  wallet: "5190576863226933563", support_pro: "5190498849440931467", facebook: "5330470948854314862",
  whatsapp: "5233354831984353090", instagram: "5364310996179503764", tiktok: "5391044040860906456",
  telegram: "5364125616801073577", imo: "6237849688544910140", timer: "6084396322444544568",
  refresh: "6282702779341346176", globe: "5399898266265475100", globe_new: "5224450179368767019",
  mobile: "5407025283456835913", stats: "6212722789833514739", back: "5352759161945867747",
  money: "6170011680831969294", users: "5372926953978341366", handshake: "5456371000239212004",
  tv: "5373330964372004748", broadcast: "5316847419965579451", clipboard: "6301092489273018328",
  withdraw: "6185774116319006168", set_wallet: "5213470220030585409", bkash: "6237975191784266396",
  nagad: "6235336389647407554", binance: "6237610939902858402", withdraw_requests: "6239911547724895865",
  otp_settings: "6001546944470587024", otp_group: "5195343031384950165", last_48h_otp: "6249228719064356119",
  number_copy: "5861680977994060034", otp_copy: "5330115548900501467", otp_bubbles: "6192618748000609137",
  dollar: "5258435482487900483", otp_icon: "6235235303297128975", channel_settings: "6239911547724895865",
  lb_otp: "5353032893096567467", lb_money: "5190576863226933563", lb_rate: "5420396762189831222",
  rank_1: "5352651766288652742", rank_2: "5355186458418257716", rank_3: "5352867219028091093",
  rank_4: "5352566657216714037", rank_5: "5353086880835474989", lb_trophy: "6266973397922616654",
  lb_refresh: "6282702779341346176", lb_timer: "5978841844673416652", lb_rules: "5264821604935804414",
  lb_crown: "6266995104687330978", download: "6266818688905648040",
};

const PLATFORM_EMOJIS = {
  Whatsapp: CUSTOM_EMOJIS.whatsapp, WhatsApp: CUSTOM_EMOJIS.whatsapp, Telegram: CUSTOM_EMOJIS.telegram,
  Facebook: CUSTOM_EMOJIS.facebook, Tiktok: CUSTOM_EMOJIS.tiktok, TikTok: CUSTOM_EMOJIS.tiktok,
  Instagram: CUSTOM_EMOJIS.instagram, IMO: CUSTOM_EMOJIS.imo, Imo: CUSTOM_EMOJIS.imo,
};

const FLAG_CUSTOM_EMOJIS = {
  US: "5913463998522592692", UA: "5911406692007941050", PL: "5913550391789752571", KZ: "5913724621433082323",
  CN: "5913779335021466780", AZ: "5911197578640233518", RU: "5913274246867456342", ZM: "5913564754160389778",
  BR: "5911148568768418614", IN: "5913754823643107921", GB: "5913443365499703513", TR: "5910995113881901195",
  JP: "5913293711659241040", DE: "5911096835887337583", UZ: "5911051846104912282", YE: "5913346492512341993",
  VN: "5913428887164949581", AE: "5913726554168365343", CH: "5913271227505448072", TJ: "5911287639809463107",
  TZ: "5911418949844603556", TH: "5913617968805187987", TG: "5913423260757790970", TN: "5911332947419468671",
  TM: "5913315521503170180", UG: "5913488939397681980", SE: "5911156510162949403", SZ: "5913374525763883286",
  SR: "5913275539652611719", SD: "5911387497799094470", ES: "5911193287967904547", LK: "5911293163137406640",
  SS: "5911406262511211744", KR: "5913371673905598425", ZA: "5911203119148044594", SN: "5910995302860461643",
  RS: "5913592598433369871", SC: "5911185183364616913", SL: "5911210450657218661", SG: "5911531460808051849",
  SI: "5913431983836368644", SK: "5913751666842145020", SB: "5911482712929080608", SO: "5911397852965244436",
  SA: "5911300687920108242", ST: "5913574331937462345", SM: "5913587968458625465", WS: "5913325971158602854",
  KN: "5913691898077253637", VC: "5911318941531116255", LC: "5911243659344351824", PS: "5913684768431541668",
  PG: "5911107251183030903", PY: "5911014265141072316", PE: "5911207993935925780", PH: "5911268638874145162",
  PT: "5911023653939581472", QA: "5911260864983339619", RO: "5913460373570195273", RW: "5911455229433352234",
  NL: "5913367645226275100", NP: "5913496520014958723", NA: "5911108535378252443", MZ: "5911333419865871464",
  MA: "5911482111633658301", ME: "5913239436157522151", MC: "5911245347266500057", MN: "5911041383564580038",
  MD: "5913456847402045950", MV: "5913501399097806832", ML: "5911305266355245916", MT: "5911023714069123567",
  MU: "5913291113204027321", MX: "5913687302462246518", FM: "5911271104185373336", MY: "5913654360063087453",
  KE: "5913656245553730622", MG: "5913766918271012920", MK: "5913394029210374721", LU: "5913390842344640293",
  LT: "5911172315642597775", LI: "5911166650580734660", LY: "5911236989260140996", LR: "5913324167272337727",
  XK: "5911433681582429010", KW: "5913290705182134003", KG: "5911202161370337549", LA: "5913718526874489279",
  LV: "5913738489882480243", LB: "5911504273664905447", LS: "5911059881988723711", JO: "5913234136167878475",
  JM: "5913232280742006526", IE: "5913427959452012488", IT: "5913688444923547525", IL: "5911471936856134692",
  IQ: "5911382442622587735", IR: "5920160977818489355", ID: "5913479361620611038", GT: "5913324858762072330",
  GW: "5911398694778836149", GY: "5913579412883771480", HT: "5913459789454643194", HN: "5911406889576436289",
  HU: "5913767635530551104", IS: "5911047899029967246", GR: "5911210399117611448", GH: "5913391155877252952",
  GE: "5913434771270144023", GM: "5913657267755945883", GA: "5911037896051137264", FR: "5913605586414473124",
  FI: "5911041344909873378", FJ: "5911393832875856716", ET: "5911078333168227043", DO: "5911152099231536123",
  TL: "5911141915864076479", EC: "5911273865849347408", SV: "5913238624408703010", EG: "5913694831539916769",
  EE: "5910986042910969906", DK: "5911206009661034712", CY: "5911023550860366409", HR: "5913692684056269311",
  CR: "5911261745451635030", CG: "5911338788574990168", CD: "5913770362834783827", KM: "5911338582416560604",
  KH: "5913699998385573485", CM: "5911172109484167745", CA: "5913623736946265914", CV: "5913571501554012193",
  CZ: "5911198691036764307", CL: "5911470957603592832", CO: "5913773060074246009", BF: "5913407764515786948",
  BG: "5911263776971168517", BN: "5911336409163109113", BW: "5911513782722499475", BA: "5913700002680541032",
  BO: "5913638795101606133", BT: "5913236734623093021", BJ: "5913735869952430547", AR: "5913573356979884082",
  AU: "5913632326880858455", AT: "5911338831524664592", BD: "5911365056594973179", BH: "5913581663446634403",
  BB: "5911016996740272263", BE: "5913529642802745141", BZ: "5913355005137522807", AG: "5913389025573475085",
  AO: "5913753316109586411", AD: "5911314702398396902", DZ: "5913782968563800236", AL: "5911357458797826163",
  AF: "5913492040364068694", ZW: "5911092502265336396", MM: "5433666360003540231",
};

const DIAL_TO_ISO = {
  "1": "US", "7": "RU", "20": "EG", "27": "ZA", "30": "GR", "31": "NL", "32": "BE", "33": "FR", "34": "ES", "36": "HU",
  "39": "IT", "40": "RO", "41": "CH", "43": "AT", "44": "GB", "45": "DK", "46": "SE", "47": "NO", "48": "PL", "49": "DE",
  "51": "PE", "52": "MX", "53": "CU", "54": "AR", "55": "BR", "56": "CL", "57": "CO", "58": "VE", "60": "MY", "61": "AU",
  "62": "ID", "63": "PH", "64": "NZ", "65": "SG", "66": "TH", "81": "JP", "82": "KR", "84": "VN", "86": "CN", "90": "TR",
  "91": "IN", "92": "PK", "93": "AF", "94": "LK", "95": "MM", "98": "IR", "211": "SS", "212": "MA", "213": "DZ", "216": "TN",
  "218": "LY", "220": "GM", "221": "SN", "222": "MR", "223": "ML", "224": "GN", "225": "CI", "226": "BF", "227": "NE", "228": "TG",
  "229": "BJ", "230": "MU", "231": "LR", "232": "SL", "233": "GH", "234": "NG", "235": "TD", "236": "CF", "237": "CM", "238": "CV",
  "239": "ST", "240": "GQ", "241": "GA", "242": "CG", "243": "CD", "244": "AO", "245": "GW", "248": "SC", "249": "SD", "250": "RW",
  "251": "ET", "252": "SO", "253": "DJ", "254": "KE", "255": "TZ", "256": "UG", "257": "BI", "258": "MZ", "260": "ZM", "261": "MG",
  "262": "RE", "263": "ZW", "264": "NA", "265": "MW", "266": "LS", "267": "BW", "268": "SZ", "269": "KM", "290": "SH", "291": "ER",
  "297": "AW", "298": "FO", "299": "GL", "350": "GI", "351": "PT", "352": "LU", "353": "IE", "354": "IS", "355": "AL", "356": "MT",
  "357": "CY", "358": "FI", "359": "BG", "370": "LT", "371": "LV", "372": "EE", "373": "MD", "374": "AM", "375": "BY", "376": "AD",
  "377": "MC", "378": "SM", "379": "VA", "380": "UA", "381": "RS", "382": "ME", "383": "XK", "385": "HR", "386": "SI", "387": "BA",
  "389": "MK", "420": "CZ", "421": "SK", "423": "LI", "500": "FK", "501": "BZ", "502": "GT", "503": "SV", "504": "HN", "505": "NI",
  "506": "CR", "507": "PA", "508": "PM", "509": "HT", "590": "GP", "591": "BO", "592": "GY", "593": "EC", "594": "GF", "595": "PY",
  "596": "MQ", "597": "SR", "598": "UY", "599": "CW", "670": "TL", "673": "BN", "674": "NR", "675": "PG", "676": "TO", "677": "SB",
  "678": "VU", "679": "FJ", "680": "PW", "681": "WF", "682": "CK", "683": "NU", "685": "WS", "686": "KI", "687": "NC", "688": "TV",
  "689": "PF", "690": "TK", "691": "FM", "692": "MH", "850": "KP", "852": "HK", "853": "MO", "855": "KH", "856": "LA", "880": "BD",
  "886": "TW", "960": "MV", "961": "LB", "962": "JO", "963": "SY", "964": "IQ", "965": "KW", "966": "SA", "967": "YE", "968": "OM",
  "970": "PS", "971": "AE", "972": "IL", "973": "BH", "974": "QA", "975": "BT", "976": "MN", "977": "NP", "992": "TJ", "993": "TM",
  "994": "AZ", "995": "GE", "996": "KG", "998": "UZ",
  "247": "AC", "6723": "NF",
  "1242": "BS", "1246": "BB", "1264": "AI", "1268": "AG", "1284": "VG", "1340": "VI", "1345": "KY",
  "1441": "BM", "1473": "GD", "1649": "TC", "1664": "MS", "1670": "MP", "1671": "GU", "1684": "AS",
  "1721": "SX", "1758": "LC", "1767": "DM", "1784": "VC", "1787": "PR", "1809": "DO", "1868": "TT",
  "1869": "KN", "1876": "JM",
};

const EMOJI_TO_CUSTOM_TAG = {
  "❌": '<tg-emoji emoji-id="5231339530249845638">❌</tg-emoji>',
  "✅": '<tg-emoji emoji-id="6003547523057194167">✅</tg-emoji>',
  "⚡": '<tg-emoji emoji-id="4990225396306805545">⚡</tg-emoji>',
  "📱": '<tg-emoji emoji-id="5407025283456835913">📱</tg-emoji>',
  "💰": '<tg-emoji emoji-id="6170011680831969294">💰</tg-emoji>',
  "👤": '<tg-emoji emoji-id="5372926953978341366">👤</tg-emoji>',
  "⏰": '<tg-emoji emoji-id="6084396322444544568">⏰</tg-emoji>',
  "⏱️": '<tg-emoji emoji-id="6084396322444544568">⏱</tg-emoji>',
  "⏱": '<tg-emoji emoji-id="6084396322444544568">⏱</tg-emoji>',
  "💳": '<tg-emoji emoji-id="6086980694460861135">💳</tg-emoji>',
  "💎": '<tg-emoji emoji-id="5328098344495490329">💎</tg-emoji>',
  "🎁": '<tg-emoji emoji-id="5328098344495490329">🎁</tg-emoji>',
  "📁": '<tg-emoji emoji-id="5433653135799228968">📁</tg-emoji>',
  "📂": '<tg-emoji emoji-id="5433653135799228968">📂</tg-emoji>',
  "🛡️": '<tg-emoji emoji-id="5352888345972187597">🛡</tg-emoji>',
  "🛡": '<tg-emoji emoji-id="5352888345972187597">🛡</tg-emoji>',
  "📢": '<tg-emoji emoji-id="5316847419965579451">📢</tg-emoji>',
  "🟢": '<tg-emoji emoji-id="6001546944470587024">🟢</tg-emoji>',
  "🔴": '<tg-emoji emoji-id="5231339530249845638">🔴</tg-emoji>',
  "⚠️": '<tg-emoji emoji-id="5352888345972187597">⚠️</tg-emoji>',
  "💬": '<tg-emoji emoji-id="6192618748000609137">💬</tg-emoji>',
  "🔥": '<tg-emoji emoji-id="4990225396306805545">⚡</tg-emoji>',
  "🌐": '<tg-emoji emoji-id="5399898266265475100">🌐</tg-emoji>',
  "🌍": '<tg-emoji emoji-id="5399898266265475100">🌍</tg-emoji>',
  "👥": '<tg-emoji emoji-id="5372926953978341366">👥</tg-emoji>',
  "🔄": '<tg-emoji emoji-id="6282702779341346176">🔄</tg-emoji>',
  "🗑️": '<tg-emoji emoji-id="5231339530249845638">🗑</tg-emoji>',
  "🗑": '<tg-emoji emoji-id="5231339530249845638">🗑</tg-emoji>',
  "📋": '<tg-emoji emoji-id="6301092489273018328">📋</tg-emoji>',
  "👝": '<tg-emoji emoji-id="6086980694460861135">👝</tg-emoji>',
  "🏆": '<tg-emoji emoji-id="6266973397922616654">🏆</tg-emoji>',
  "⏳": '<tg-emoji emoji-id="5978841844673416652">⏳</tg-emoji>',
  "📜": '<tg-emoji emoji-id="5264821604935804414">📜</tg-emoji>',
  "👑": '<tg-emoji emoji-id="6266995104687330978">👑</tg-emoji>',
  "🏅": '<tg-emoji emoji-id="6212722789833514739">🏅</tg-emoji>',
  "🎖️": '<tg-emoji emoji-id="6212722789833514739">🎖</tg-emoji>',
  "🎖": '<tg-emoji emoji-id="6212722789833514739">🎖</tg-emoji>',
};

const SERVICE_NORM_MAP = {
  fb: "Facebook", facebook: "Facebook", meta: "Facebook", "fb-otp": "Facebook", fb_otp: "Facebook", messenger: "Facebook",
  wa: "WhatsApp", whatsapp: "WhatsApp", "whatsapp business": "WhatsApp", wsapp: "WhatsApp",
  g: "Google", google: "Google", gmail: "Google", "g-mail": "Google", youtube: "Google",
  tg: "Telegram", telegram: "Telegram",
  ig: "Instagram", instagram: "Instagram", insta: "Instagram",
  tt: "Tiktok", tiktok: "Tiktok", "tik tok": "Tiktok", bytedance: "Tiktok",
  imo: "IMO",
};

const DEFAULT_SERVICE_NORMAL_ICONS = {
  Facebook: "📘", WhatsApp: "💬", Google: "🔍", Telegram: "✈️",
  Instagram: "📸", Tiktok: "🎵", TikTok: "🎵", IMO: "📞",
  Uber: "🚗", Discord: "🎮", Snapchat: "👻", Twitter: "🐦",
  PayPal: "💳", Amazon: "📦", Shein: "👗", eBay: "🛒",
  Shop: "🛍️", Rednote: "📕", Alligator: "🐊",
};
const DEFAULT_PLATFORMS = {
  Facebook: { name: "Facebook", emoji_id: "5330470948854314862", icon: "📘", short: "FB" },
  WhatsApp: { name: "WhatsApp", emoji_id: "5233354831984353090", icon: "💬", short: "WA" },
  Google: { name: "Google", emoji_id: "", icon: "🔍", short: "G" },
  Telegram: { name: "Telegram", emoji_id: "5364125616801073577", icon: "✈️", short: "TG" },
  Instagram: { name: "Instagram", emoji_id: "5364310996179503764", icon: "📸", short: "IG" },
  Tiktok: { name: "Tiktok", emoji_id: "5391044040860906456", icon: "🎵", short: "TT" },
  IMO: { name: "IMO", emoji_id: "6237849688544910140", icon: "📞", short: "IMO" },
};

const DEFAULT_WALLET_CONFIG = {
  service_rates: {
    Facebook: { global: 0.5, country: {} }, WhatsApp: { global: 0.5, country: {} },
    Google: { global: 0.5, country: {} }, Telegram: { global: 0.5, country: {} },
    Instagram: { global: 0.5, country: {} }, Tiktok: { global: 0.5, country: {} },
  },
  min_withdraw: 10.0, withdraw_enabled: true, referral_percent: 5.0,
  required_channels: [], usd_to_bdt_rate: 128.0, default_currency: "BDT", dual_currency_enabled: true, usd_to_bdt_migrated: true, main_channel_url: "", support_username: "",
  oxapay: { api_key: "", currency: "POL", network: "POLYGON", callback_url: "" },
  manual_withdraw: { enabled: true, min_amount: 10.0, instructions: "Send Bkash number to receive manual payment." },
  auto_withdraw_limit_per_day: 3, withdraw_tutorial_url: "",
  hidden_numbers: {}, stock_notify_enabled: true, use_custom_emojis: true, live_traffic_minutes: 60, live_traffic_window: 60, live_traffic_fast: 6, live_traffic_med: 3, live_traffic_mode: 1, live_traffic_show_time: true,
  external_traffic_api: { enabled: true, url: "", last_sync: 0, last_count: 0 },
  withdraw_methods: {
    Bkash: { min_withdraw: 10.0, emoji_id: "6237975191784266396" },
    Nagad: { min_withdraw: 10.0, emoji_id: "6235336389647407554" },
    Binance: { min_withdraw: 50.0, emoji_id: "6237610939902858402" },
  },
  channel_logs: {
    withdraw: { enabled: false, chat_id: "", bot_token: "" },
    otp_group: { enabled: true, chat_id: "", bot_token: "", channel_url: "" },
    otp_logs: { enabled: false, chat_id: "", bot_token: "" },
    otp: { enabled: false, chat_id: "", bot_token: "", channel_url: "" },
  },
  number_filter: { enabled: true, duration_hours: 24 },
  bulk_default_limit: 30, bulk_default_cooldown_mins: 0,
  default_number_limit: 2, country_number_limits: {},
  otp_inbox_api: { enabled: true, interval_seconds: 5, last_run: 0, apis: [] },
  otp_log_day_start_mins: 0,
  sub_admins: {},
};

const DEFAULT_LEADERBOARD = {
  daily_stats: {}, daily_payouts: {}, daily_service_payouts: {}, history: {}, claims: {},
  settings: {
    enabled: true, cycle_type: "weekly", cycle_hours: 168,
    bonus_pool: 0,
    auto_pool_enabled: true,
    auto_pool_percent: 10,
    auto_live_time: "18:00",
    auto_live_day: "",
    rank_percents: [40, 30, 20, 6, 4],
    reward_text: "",
    rates: { diamond: 0.3, gold: 0.25, silver: 0.15, none: 0.1 },
    requirements: { diamond_min: 31, gold_min: 10, silver_min: 5, streak_days: 7 },
    top_display_count: 10, top_winners_count: 5, claim_duration_hours: 24,
    min_otps_for_bonus: 50,
  },
};

const CHANNEL_TITLE_CACHE = {};

// ============ 2. UTILITIES & PURE-JS XLSX PARSER ============
function nowTs() { return Math.floor(Date.now() / 1000); }
function escapeHtml(str) { return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function tgEmoji(emojiId, fallback = "✨") {
  if (globalThis._useCustomEmojis === false) return fallback;
  return `<tg-emoji emoji-id="${emojiId || CUSTOM_EMOJIS.diamond}">${fallback}</tg-emoji>`;
}

const _sortedPrem = Object.keys(EMOJI_TO_CUSTOM_TAG).sort((a, b) => b.length - a.length);
const _premRegex = new RegExp(_sortedPrem.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
function premiumizeText(t) {
  if (!t || typeof t !== "string" || globalThis._useCustomEmojis === false) return t;
  return t.split(/(<tg-emoji[^>]*>.*?<\/tg-emoji>)/g).map((tok) => tok.startsWith("<tg-emoji") ? tok : tok.replace(_premRegex, (m) => EMOJI_TO_CUSTOM_TAG[m] || m)).join("");
}

function splitCountryProvider(key) {
  if (!key) return ["", ""];
  const s = String(key).trim();
  const idx = s.indexOf("#");
  return idx !== -1 ? [s.slice(0, idx).trim(), s.slice(idx + 1).trim()] : [s, ""];
}
function makeCountryProviderKey(ccode, provider = "") {
  const prov = (provider || "").trim();
  return prov ? `${String(ccode).trim()}#${prov}` : String(ccode).trim();
}
function getCountryDisplayName(key) {
  const [ccode, prov] = splitCountryProvider(key);
  const cname = COUNTRY_MAP[ccode] || ccode;
  const clean = cname.split("/")[0].replace(/_/g, " ").replace(/[^a-zA-Z0-9\s/]/g, "").replace(/\s+/g, " ").trim() || ccode;
  return prov ? `${clean} ${prov}` : clean;
}
const _flagUnicodeCache = new Map();
const _flagEidCache = new Map();
const _isoCache = new Map();
function getCountryFlagUnicode(key) {
  const [ccode] = splitCountryProvider(key);
  const ck = String(ccode || "");
  if (_flagUnicodeCache.has(ck)) return _flagUnicodeCache.get(ck);
  const cname = COUNTRY_MAP[ck] || ck;
  const m = cname.match(/^([^\x00-\x7F]+(?:\u200d[^\x00-\x7F]+)*)/);
  let res = m ? m[1] : "";
  if (!res && cname) {
    const low = cname.toLowerCase();
    for (const [k, v] of Object.entries(COUNTRY_MAP)) {
      if (!/^\d+$/.test(k)) continue;
      const vn = v.replace(/[^\x00-\x7F]/g, "").split("/")[0].trim().toLowerCase();
      if (vn && (low.startsWith(vn) || low.includes(vn))) {
        const vm = v.match(/^([^\x00-\x7F]+)/);
        if (vm) { res = vm[1]; break; }
      }
    }
  }
  const finalFlag = res || "🏳️";
  if (_flagUnicodeCache.size >= 600) _flagUnicodeCache.clear();
  _flagUnicodeCache.set(ck, finalFlag);
  return finalFlag;
}
function getCountryButtonLabel(key) {
  return `${getCountryFlagUnicode(key)} ${getCountryDisplayName(key)}`;
}
function parseTypedCountryInput(rawText, entities = []) {
  const txt = String(rawText || "").trim();
  const hasPipe = txt.includes("|");
  let code = "", name = "";
  if (hasPipe) {
    const [rawCode, rawName] = txt.split("|").map((s) => s.trim());
    const digits = rawCode.replace(/[^\d]/g, "");
    code = digits && /^\+?\d+$/.test(rawCode) ? digits : rawCode.replace(/[^a-zA-Z0-9#_-]/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
    name = rawName || getCountryDisplayName(code);
  } else if (/^\+?\d+$/.test(txt)) {
    code = txt.replace(/[^\d]/g, "");
    name = getCountryDisplayName(code);
  } else {
    name = txt;
    code = name.replace(/[^a-zA-Z0-9#_-]/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || `cty_${nowTs()}`;
  }
  const iconId = (entities || []).find((e) => e.type === "custom_emoji")?.custom_emoji_id || "";
  return { code, name, iconId };
}
function upsertCustomCountryConfig(walletConfig, code, name, iconId = "") {
  if (!Array.isArray(walletConfig.custom_countries)) walletConfig.custom_countries = [];
  const existingC = walletConfig.custom_countries.find((c) => String(c.code) === String(code));
  if (existingC) { existingC.name = name; if (iconId) existingC.icon_id = iconId; }
  else walletConfig.custom_countries.push({ code: String(code), name, ...(iconId ? { icon_id: iconId } : {}) });
  COUNTRY_MAP[String(code)] = name;
}
function getCountryEntryLabel(code, walletConfig) {
  const saved = walletConfig?.custom_countries || [];
  const custom = saved.find((c) => String(c?.code || "") === String(code));
  const rawLabel = (custom?.name && /[^\x00-\x7F]/.test(custom.name)) ? custom.name : getCountryButtonLabel(code);
  const suffix = /^\d+$/.test(String(code)) ? ` (+${code})` : "";
  return { code: String(code), label: rawLabel, display: `${rawLabel}${suffix}` };
}
function getSelectedAdminCountries(walletConfig) {
  const selectedList = Array.isArray(walletConfig?.selected_add_countries)
    ? walletConfig.selected_add_countries.map((c) => String(c || "").trim()).filter(Boolean)
    : [];
  const out = [];
  const seen = new Set();
  for (const code of selectedList) {
    if (seen.has(code)) continue;
    seen.add(code);
    out.push(getCountryEntryLabel(code, walletConfig));
  }
  return out;
}
function getWorldCountriesCatalog(walletConfig) {
  const popular = ["880", "91", "92", "977", "1", "44", "62", "84", "7", "234", "254", "60", "63", "66", "90", "55", "33", "49", "39", "34", "86", "81", "82", "20", "27", "966", "971", "98", "380", "48"];
  const selectedSet = new Set(getSelectedAdminCountries(walletConfig).map((c) => c.code));
  const out = [];
  const seen = new Set();
  for (const code of popular) {
    if (!BASE_WORLD_CODES.has(code) || seen.has(code)) continue;
    seen.add(code);
    out.push({ ...getCountryEntryLabel(code, walletConfig), selected: selectedSet.has(code) });
  }
  const rest = [...BASE_WORLD_CODES]
    .filter((code) => !seen.has(code))
    .map((code) => ({ ...getCountryEntryLabel(code, walletConfig), sortKey: getCountryDisplayName(code).toLowerCase(), selected: selectedSet.has(code) }))
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  for (const r of rest) out.push({ code: r.code, label: r.label, display: r.display, selected: r.selected });
  return out;
}
function searchAddCountries(allCountries, rawQuery) {
  const qRaw = String(rawQuery || "").trim();
  const qDigits = qRaw.replace(/[^\d]/g, "");
  const qLower = qRaw.toLowerCase();
  const scored = [];
  for (const c of allCountries) {
    const code = String(c.code || "");
    const lowLabel = String(c.label || "").toLowerCase();
    const lowRaw = String(COUNTRY_MAP[code] || "").toLowerCase();
    let score = 99;
    if (qDigits && /^\+?\d+$/.test(qRaw)) {
      if (code === qDigits) score = 0;
      else if (code.startsWith(qDigits)) score = 1;
      else if (code.includes(qDigits)) score = 3;
    } else {
      if (qDigits && code === qDigits) score = 0;
      else if (qDigits && code.startsWith(qDigits)) score = 1;
      else if (qLower && (lowLabel.includes(qLower) || lowRaw.includes(qLower))) score = 2;
      else if (qDigits && code.includes(qDigits)) score = 3;
    }
    if (score < 99) scored.push({ ...c, score });
  }
  scored.sort((a, b) => (a.score - b.score) || ((b.selected ? 1 : 0) - (a.selected ? 1 : 0)) || (a.code.length - b.code.length) || a.label.localeCompare(b.label));
  return scored.slice(0, 20);
}
function buildAddCountryFirstScreen(svc, prov, walletConfig, removeMode = false) {
  const selected = getSelectedAdminCountries(walletConfig);
  const rmActive = Boolean(removeMode && selected.length > 0);
  const rows = [];
  for (let i = 0; i < selected.length; i += 2) {
    rows.push(selected.slice(i, i + 2).map((c, j) => {
      const idx = i + j;
      const codeCb = `adm_add_code|${c.code}`;
      const unpinCb = `adm_add_unpin|${c.code}`;
      return btn(rmActive ? `❌ ${c.display}` : c.display, {
        callback_data: rmActive ? (unpinCb.length <= 64 ? unpinCb : `adm_add_unpin|${idx}`) : (codeCb.length <= 64 ? codeCb : `adm_add_c|${idx}`),
        style: rmActive ? "danger" : "success",
      });
    }));
  }
  rows.push([
    btn("✏️ Type Name / Country", { callback_data: "adm_add_c|TYPE", style: "success" }),
    btn("➕ কান্ট্রি যোগ (World)", { callback_data: "adm_add_world|0", style: "primary" }),
  ]);
  const ctrlRow = [btn("🤖 Auto-Detect", { callback_data: "adm_add_c|AUTO", style: "primary" })];
  if (selected.length) ctrlRow.push(btn(rmActive ? "✅ Done Removing" : "🗑️ Remove Country", { callback_data: "adm_add_remove_mode", style: rmActive ? "success" : "danger" }));
  rows.push(ctrlRow);
  rows.push([btn("🔙 Back to Services", { callback_data: "adm_add", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const provTxt = prov ? ` (${escapeHtml(prov)})` : "";
  const hdr = rmActive
    ? `🗑️ <b>Remove Added Countries — ${escapeHtml(svc)}${provTxt}</b>\n<i>যেকোনো দেশে ক্লিক করলে সেটি প্রথম স্ক্রিন থেকে সরে যাবে:</i>`
    : selected.length
      ? `🌍 <b>Select Country for ${escapeHtml(svc)}${provTxt}</b>\n<i>উপরে আপনার সিলেক্ট করা ${selected.length}টি কান্ট্রি রয়েছে — ক্লিক করুন অথবা নতুন দেশ টাইপ/যোগ করুন:</i>`
      : `🌍 <b>Select Country for ${escapeHtml(svc)}${provTxt}</b>\n<i>কোনো কান্ট্রি যোগ করা নেই। দেশ টাইপ করে আনুন অথবা "➕ কান্ট্রি যোগ (World)" থেকে বিশ্বের দেশ সিলেক্ট করে উপরে নিয়ে আসুন:</i>`;
  return { text: hdr, kb: ikb(rows), codes: selected.map((c) => c.code) };
}
function buildWorldCountriesPickerView(mode, svc, prov, catalog, page = 0, walletConfig = {}, note = "", query = "") {
  const selectedSet = new Set(getSelectedAdminCountries(walletConfig).map((c) => c.code));
  const perPage = 28;
  const totalPages = Math.max(1, Math.ceil(catalog.length / perPage));
  const curPage = Math.max(0, Math.min(page, totalPages - 1));
  const offset = curPage * perPage;
  const slice = catalog.slice(offset, offset + perPage);
  const doneCb = mode === "manage" ? "adm_countries_menu" : "adm_add_back_first";
  const rows = [
    [
      btn("🔍 Search Country", { callback_data: "adm_world_search", style: "primary" }),
      btn(`✅ Done (${selectedSet.size} Added)`, { callback_data: doneCb, style: "success" }),
    ],
  ];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(slice.slice(i, i + 2).map((c, j) => {
      const idx = i + j;
      const isSel = selectedSet.has(String(c.code));
      return btn(`${isSel ? "✅ " : ""}${c.display}`, {
        callback_data: `adm_world_pick|${idx}`,
        ...(isSel ? { style: "success" } : {}),
      });
    }));
  }
  if (!query && totalPages > 1) {
    const nav = [];
    const navPrefix = mode === "manage" ? "adm_mgr_world" : "adm_add_world";
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `${navPrefix}|${curPage - 1}`, style: "primary" }));
    nav.push(btn(`📄 ${curPage + 1}/${totalPages} (${catalog.length})`, { callback_data: "noop" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `${navPrefix}|${curPage + 1}`, style: "primary" }));
    rows.push(nav);
  } else if (query) {
    rows.push([btn("🌍 All World Countries", { callback_data: mode === "manage" ? "adm_mgr_world|0" : "adm_add_world|0", style: "primary" })]);
  }
  rows.push([btn("🔙 Back", { callback_data: doneCb, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const noteLine = note ? `\n${note}\n` : "\n";
  const title = query
    ? `🔍 <b>World Search: "${escapeHtml(query)}" (${catalog.length})</b>`
    : `🌍 <b>বিশ্বের সব দেশ (Add Country)</b> — Page ${curPage + 1}/${totalPages}`;
  const text = `${title}${noteLine}<i>যেকোনো দেশে ট্যাপ করলে সেটি প্রথম স্ক্রিনের উপরে যোগ হবে (সবুজ ✅ চিহ্ন দেখলে বুঝতে পারবেন যোগ হয়েছে):</i>`;
  return { text, kb: ikb(rows), codes: slice.map((c) => c.code), curPage, totalPages };
}
function buildTypedCountryResultView(svc, rawQuery, items, walletConfig) {
  const selectedSet = new Set(getSelectedAdminCountries(walletConfig).map((c) => c.code));
  const rows = items.map((m, idx) => {
    const isSel = selectedSet.has(String(m.code));
    return [
      btn(m.display, { callback_data: `adm_add_c|${idx}`, style: "primary" }),
      btn(isSel ? "✅ Added Top" : "➕ Add to Top", { callback_data: `adm_add_pin_typed|${idx}`, style: isSel ? "success" : "primary" }),
    ];
  });
  rows.push([
    btn("✏️ Type Another", { callback_data: "adm_add_c|TYPE", style: "success" }),
    btn("➕ World List", { callback_data: "adm_add_world|0", style: "primary" }),
  ]);
  rows.push([btn("🔙 Back to First Screen", { callback_data: "adm_add_back_first", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = `🌍 <b>Typed Country: "${escapeHtml(rawQuery)}"</b> (${escapeHtml(svc)})\n\nদেশটিতে ক্লিক করে নাম্বার যোগ করুন অথবা <b>➕ Add to Top</b> দিয়ে প্রথম স্ক্রিনের উপরে রেখে দিন:`;
  return { text, kb: ikb(rows) };
}
function normalizeExtraBaseCode(baseCode) {
  const [raw] = splitCountryProvider(baseCode);
  const clean = String(raw || "").trim();
  if (!clean || clean === "AUTO" || clean === "undefined" || clean === "null") return "";
  return clean;
}
function getCountryExtrasList(walletConfig, baseCode) {
  const key = normalizeExtraBaseCode(baseCode);
  const raw = key && walletConfig?.country_extras && Array.isArray(walletConfig.country_extras[key]) ? walletConfig.country_extras[key] : [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const clean = String(item || "").replace(/[#|\r\n]+/g, " ").trim().slice(0, 32);
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(clean);
  }
  return out;
}
function addCountryExtraConfig(walletConfig, baseCode, rawExtra) {
  const key = normalizeExtraBaseCode(baseCode);
  const clean = String(rawExtra || "").replace(/[#|\r\n]+/g, " ").trim().slice(0, 32);
  if (!key || !clean) return "";
  if (!walletConfig.country_extras || typeof walletConfig.country_extras !== "object") walletConfig.country_extras = {};
  const list = getCountryExtrasList(walletConfig, key);
  if (!list.some((x) => x.toLowerCase() === clean.toLowerCase())) list.push(clean);
  walletConfig.country_extras[key] = list;
  return clean;
}
function removeCountryExtraConfig(walletConfig, baseCode, extraName) {
  const key = normalizeExtraBaseCode(baseCode);
  if (!key || !walletConfig?.country_extras?.[key]) return;
  const target = String(extraName || "").toLowerCase();
  const next = getCountryExtrasList(walletConfig, key).filter((x) => x.toLowerCase() !== target);
  if (next.length) walletConfig.country_extras[key] = next;
  else delete walletConfig.country_extras[key];
}
function clearCountryExtrasConfig(walletConfig, baseCode) {
  const key = normalizeExtraBaseCode(baseCode);
  if (!key || !walletConfig?.country_extras) return;
  delete walletConfig.country_extras[key];
}
function buildCountryExtraPickerView(svc, prov, baseCode, walletConfig, removeMode = false) {
  const cleanBase = normalizeExtraBaseCode(baseCode);
  const entry = getCountryEntryLabel(cleanBase, walletConfig);
  const extras = getCountryExtrasList(walletConfig, cleanBase);
  const rmActive = Boolean(removeMode && extras.length > 0);
  const rows = [];
  for (let i = 0; i < extras.length; i += 2) {
    rows.push(extras.slice(i, i + 2).map((ex, j) => {
      const idx = i + j;
      const pickCb = `adm_extra_pick|${cleanBase}|${idx}`;
      const delCb = `adm_extra_del|${cleanBase}|${idx}`;
      return btn(rmActive ? `❌ ${ex}` : `🏷️ ${entry.label} ${ex}`, {
        callback_data: rmActive ? (delCb.length <= 64 ? delCb : `adm_extra_del|${idx}`) : (pickCb.length <= 64 ? pickCb : `adm_extra_pick|${idx}`),
        style: rmActive ? "danger" : "success",
      });
    }));
  }
  const defCb = `adm_extra_pick|${cleanBase}|NONE`;
  const addCb = `adm_extra_add|${cleanBase}`;
  rows.push([
    btn(`⚙️ Default (${entry.label})`, { callback_data: defCb.length <= 64 ? defCb : "adm_extra_pick|NONE", style: "primary" }),
    btn("➕ Add Extra", { callback_data: addCb.length <= 64 ? addCb : "adm_extra_add", style: "success" }),
  ]);
  if (rmActive && extras.length > 1) {
    const clrCb = `adm_extra_clear|${cleanBase}`;
    if (clrCb.length <= 64) rows.push([btn(`🧹 Clear All ${entry.label} Extras`, { callback_data: clrCb, style: "danger" })]);
  }
  const bottomRow = [];
  const rmCb = `adm_extra_rm_mode|${cleanBase}`;
  if (extras.length) bottomRow.push(btn(rmActive ? "✅ Done Removing" : "🗑️ Remove Extra", { callback_data: rmCb.length <= 64 ? rmCb : "adm_extra_rm_mode", style: rmActive ? "success" : "danger" }));
  bottomRow.push(btn("🔙 Back to Countries", { callback_data: "adm_add_back_first", icon_custom_emoji_id: CUSTOM_EMOJIS.back }));
  rows.push(bottomRow);
  const previewExample = extras.length ? `${entry.label} ${extras[0]}` : `${entry.label} High`;
  const text = rmActive
    ? `🗑️ <b>Remove Extra from ${escapeHtml(entry.display)}</b>\n<i>যেকোনো Extra-তে ক্লিক করলে শুধু ${escapeHtml(entry.label)} থেকে সেটি মুছে যাবে:</i>`
    : `🏷️ <b>Select Extra for ${escapeHtml(entry.display)}</b>\n📦 <b>Service:</b> ${escapeHtml(svc)}${extras.length ? `\n\n<i>শুধু <b>${escapeHtml(entry.label)}</b>-এর জন্য সেভ করা Extra-গুলো নিচে দেখাচ্ছে (যেমন <b>${escapeHtml(previewExample)}</b>) — একটি বেছে নিন অথবা নতুন যোগ করুন:</i>` : `\n\n<i><b>${escapeHtml(entry.label)}</b>-এর জন্য কোনো Extra যোগ করা নেই। শুধু এই দেশের জন্য Extra যোগ করতে "➕ Add Extra" চাপুন, অথবা সরাসরি "⚙️ Default (${escapeHtml(entry.label)})" চাপুন:</i>`}`;
  return { text, kb: ikb(rows), extras };
}
function buildManageCountryExtrasView(baseCode, walletConfig) {
  const cleanBase = normalizeExtraBaseCode(baseCode);
  const entry = getCountryEntryLabel(cleanBase, walletConfig);
  const extras = getCountryExtrasList(walletConfig, cleanBase);
  const rows = [];
  for (let i = 0; i < extras.length; i += 2) {
    rows.push(extras.slice(i, i + 2).map((ex, j) => {
      const idx = i + j;
      const cDelCb = `adm_cty_extra_del|${cleanBase}|${idx}`;
      return btn(`🗑️ ${ex}`, { callback_data: cDelCb.length <= 64 ? cDelCb : `adm_cty_extra_del|${idx}`, style: "danger" });
    }));
  }
  if (extras.length > 1) {
    const clrCb = `adm_extra_clear|${cleanBase}`;
    if (clrCb.length <= 64) rows.push([btn(`🧹 Clear All ${entry.label} Extras`, { callback_data: clrCb, style: "danger" })]);
  }
  rows.push([
    btn("➕ Add Extra", { callback_data: `adm_cty_extra_add|${cleanBase}`, style: "success" }),
    btn("🔙 Back", { callback_data: `adm_cty_manage|${cleanBase}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
  ]);
  const text = `🏷️ <b>Extras for ${escapeHtml(entry.display)}</b>\n\n${extras.length ? `<i>শুধু ${escapeHtml(entry.label)}-এর জন্য সেভ করা Extra (ডিলিট করতে ট্যাপ করুন):</i>` : `<i>এই দেশের জন্য কোনো Extra যোগ করা নেই। "➕ Add Extra" দিয়ে <code>High</code>, <code>VIP</code> ইত্যাদি যোগ করুন।</i>`}`;
  return { text, kb: ikb(rows), extras };
}
function adminManageCountriesView(walletConfig) {
  const selected = getSelectedAdminCountries(walletConfig);
  const customOnly = (walletConfig.custom_countries || []).filter((c) => c?.code && !selected.some((s) => s.code === String(c.code)));
  const allShown = [
    ...selected.map((s) => ({ ...s, kind: "pinned" })),
    ...customOnly.map((c) => ({ ...getCountryEntryLabel(c.code, walletConfig), kind: "custom" })),
  ];
  const rows = [];
  for (let i = 0; i < allShown.length; i += 2) {
    rows.push(allShown.slice(i, i + 2).map((c) => btn(c.display, { callback_data: `adm_cty_manage|${c.code}`, style: c.kind === "pinned" ? "success" : "primary" })));
  }
  rows.push([
    btn("✏️ Type Custom Country", { callback_data: "adm_add_country", style: "success" }),
    btn("➕ কান্ট্রি যোগ (World)", { callback_data: "adm_mgr_world|0", style: "primary" }),
  ]);
  rows.push([btn("🔙 Back", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = allShown.length
    ? `🌍 <b>Manage Countries (${allShown.length})</b>\n\nযেকোনো দেশে ক্লিক করে নাম/আইকন পরিবর্তন বা রিমুভ করুন, অথবা "কান্ট্রি যোগ" থেকে বিশ্বের দেশ যোগ করুন:`
    : `🌍 <b>Manage Countries</b>\n<i>এখনো কোনো দেশ যোগ করা নেই। নিচে থেকে "কান্ট্রি যোগ (World)" বা "Type Custom Country" ব্যবহার করুন:</i>`;
  return { text, kb: ikb(rows) };
}
function resolveCountryFlagEid(countryCode, walletConfig = null) {
  const ck = String(countryCode || "");
  const [dialCode] = splitCountryProvider(ck);
  const custom = (walletConfig?.custom_countries || []).find((c) => String(c.code) === ck || String(c.code) === String(dialCode));
  if (custom?.icon_id) return custom.icon_id;
  const memoKey = String(dialCode || ck);
  if (_flagEidCache.has(memoKey)) return _flagEidCache.get(memoKey);
  const iso = DIAL_TO_ISO[String(dialCode)] || String(dialCode).toUpperCase();
  let found = FLAG_CUSTOM_EMOJIS[iso] || null;
  if (!found) {
    const cname = (COUNTRY_MAP[String(dialCode)] || ck).replace(/[^\x00-\x7F]/g, "").toLowerCase();
    for (const [d, codeIso] of Object.entries(DIAL_TO_ISO)) {
      const mapName = (COUNTRY_MAP[d] || "").replace(/[^\x00-\x7F]/g, "").split("/")[0].trim().toLowerCase();
      if (mapName && (cname.startsWith(mapName) || cname.includes(mapName)) && FLAG_CUSTOM_EMOJIS[codeIso]) {
        found = FLAG_CUSTOM_EMOJIS[codeIso];
        break;
      }
    }
    if (!found && /\buk\b/.test(cname) && FLAG_CUSTOM_EMOJIS.GB) found = FLAG_CUSTOM_EMOJIS.GB;
    if (!found && /\busa?\b/.test(cname) && FLAG_CUSTOM_EMOJIS.US) found = FLAG_CUSTOM_EMOJIS.US;
  }
  if (_flagEidCache.size >= 600) _flagEidCache.clear();
  _flagEidCache.set(memoKey, found);
  return found;
}
function resolveCountryIso(countryKey) {
  const [ckRaw] = splitCountryProvider(countryKey);
  const ck = String(ckRaw || "").replace(/^\+/, "").trim();
  if (!ck) return "";
  if (_isoCache.has(ck)) return _isoCache.get(ck);
  let iso = DIAL_TO_ISO[ck] || "";
  if (!iso) {
    const cname = (COUNTRY_MAP[ck] || ck).replace(/[^\x00-\x7F]/g, " ").toLowerCase();
    for (const [d, codeIso] of Object.entries(DIAL_TO_ISO)) {
      const mapName = (COUNTRY_MAP[d] || "").replace(/[^\x00-\x7F]/g, "").split("/")[0].trim().toLowerCase();
      if (mapName && (cname.startsWith(mapName) || cname.includes(mapName))) { iso = codeIso; break; }
    }
    if (!iso && /\buk\b/.test(cname)) iso = "GB";
    if (!iso && /\busa?\b/.test(cname)) iso = "US";
  }
  const res = String(iso || "").toLowerCase();
  if (_isoCache.size >= 600) _isoCache.clear();
  _isoCache.set(ck, res);
  return res;
}
function getCountryFlagEmoji(countryCode, walletConfig = null) {
  if (globalThis._useCustomEmojis === false) return getCountryFlagUnicode(countryCode);
  const eid = resolveCountryFlagEid(countryCode, walletConfig);
  return eid ? `<tg-emoji emoji-id="${eid}">${getCountryFlagUnicode(countryCode)}</tg-emoji>` : `<tg-emoji emoji-id="${CUSTOM_EMOJIS.globe}">🌐</tg-emoji>`;
}
function normalizeServiceName(svcName) {
  if (!svcName) return "Facebook";
  const s = String(svcName).trim();
  const sl = s.toLowerCase();
  return SERVICE_NORM_MAP[sl] || (s === sl ? s.charAt(0).toUpperCase() + s.slice(1) : s);
}
function getPlatformObj(platName, platforms = {}) {
  const norm = normalizeServiceName(platName);
  return platforms?.[platName] || platforms?.[norm] || null;
}
function getDefaultServiceNormalIcon(platName, platforms = {}) {
  const norm = normalizeServiceName(platName);
  const pObj = getPlatformObj(platName, platforms);
  return pObj?.icon || DEFAULT_SERVICE_NORMAL_ICONS[platName] || DEFAULT_SERVICE_NORMAL_ICONS[norm] || "📱";
}
function getPlatformEmojiHtml(platName, platforms = {}, fallback = "📱") {
  const norm = normalizeServiceName(platName);
  const pObj = getPlatformObj(platName, platforms);
  const normIcon = getDefaultServiceNormalIcon(platName, platforms) || fallback;
  if (globalThis._useCustomEmojis === false) return escapeHtml(normIcon);
  if (pObj?.emoji_id) return `<tg-emoji emoji-id="${pObj.emoji_id}">${escapeHtml(normIcon)}</tg-emoji>`;
  if (pObj?.icon_cleared) return escapeHtml(normIcon);
  const eid = PLATFORM_EMOJIS[norm] || CUSTOM_EMOJIS.mobile;
  return `<tg-emoji emoji-id="${eid}">${escapeHtml(normIcon)}</tg-emoji>`;
}
function getPlatformEmojiId(platName, platforms = {}) {
  if (globalThis._useCustomEmojis === false) return "";
  const norm = normalizeServiceName(platName);
  const pObj = getPlatformObj(platName, platforms);
  if (pObj?.emoji_id) return String(pObj.emoji_id);
  if (pObj?.icon_cleared) return "";
  return PLATFORM_EMOJIS[norm] || "";
}
function serviceBtnProps(svc, platforms = {}, baseOpts = {}, suffix = "") {
  const eid = getPlatformEmojiId(svc, platforms);
  const pObj = getPlatformObj(svc, platforms);
  const fbIcon = getDefaultServiceNormalIcon(svc, platforms);
  const label = `${fbIcon} ${svc}${suffix}`;
  const opts = eid
    ? { ...baseOpts, icon_custom_emoji_id: eid }
    : (pObj?.icon_cleared ? { ...baseOpts } : { ...baseOpts, icon_custom_emoji_id: CUSTOM_EMOJIS.mobile });
  return [label, opts];
}
function wdMethodIcon(m) {
  const s = String(m || "").toLowerCase();
  if (s.includes("bkash")) return "🏦";
  if (s.includes("nagad")) return "📱";
  if (s.includes("binance") || s.includes("usdt") || s.includes("crypto")) return "🪙";
  if (s.includes("rocket")) return "🚀";
  return "💳";
}
function parseServiceIconInput(rawInput, entities = []) {
  const customEntity = (entities || []).find((e) => e.type === "custom_emoji");
  const clean = String(rawInput || "").trim().replace(/^[`"' ]+|[`"' ]+$/g, "");
  if (customEntity?.custom_emoji_id) {
    return { kind: "emoji_id", emoji_id: String(customEntity.custom_emoji_id), icon: clean ? Array.from(clean).slice(0, 2).join("") : "🌐" };
  }
  const tgTag = clean.match(/emoji-id=["']?(\d{10,25})["']?/i);
  if (tgTag) return { kind: "emoji_id", emoji_id: tgTag[1], icon: "" };
  const tgLink = clean.match(/^tg:\/\/emoji\?id=(\d{10,25})/i);
  if (tgLink) return { kind: "emoji_id", emoji_id: tgLink[1], icon: "" };
  const addEmojiPack = clean.match(/^(?:https?:\/\/)?t\.me\/addemoji\/([A-Za-z0-9_]+)/i);
  if (addEmojiPack) return { kind: "emoji_pack", pack_name: addEmojiPack[1] };
  if (/^\d{10,25}$/.test(clean)) return { kind: "emoji_id", emoji_id: clean, icon: "" };
  if (/^https?:\/\/\S+$/i.test(clean)) return { kind: "icon_url", icon_url: clean };
  if (clean) return { kind: "icon", icon: Array.from(clean).slice(0, 4).join("") };
  return null;
}
function extractCountryCode(number) {
  const num = String(number || "").replace(/^\+/, "");
  for (const len of [4, 3, 2, 1]) {
    if (num.length >= len && COUNTRY_MAP[num.slice(0, len)]) return [num.slice(0, len), num.slice(len)];
  }
  return ["unknown", num];
}
function formatNumber(number, countryCode) {
  const [dialCode] = splitCountryProvider(countryCode);
  const clean = String(number || "").trim();
  if (clean.startsWith("+")) return clean;
  if (clean.startsWith("00")) return `+${clean.slice(2)}`;
  if (dialCode && /^\d+$/.test(dialCode) && !clean.startsWith(dialCode)) return `+${dialCode}${clean}`;
  if (dialCode && clean.startsWith(dialCode)) return `+${clean}`;
  return `+${clean}`;
}
function findMatchedServiceRateObj(walletConfig, service) {
  const sClean = String(service || "").trim().toLowerCase();
  const svcRates = walletConfig?.service_rates || {};
  for (const [k, v] of Object.entries(svcRates)) { if (k.toLowerCase() === sClean) return v; }
  if (sClean) {
    for (const [k, v] of Object.entries(svcRates)) { if (sClean.includes(k.toLowerCase()) || k.toLowerCase().includes(sClean)) return v; }
  }
  return null;
}
function lookupCountryRateInMap(cMap, countryCode) {
  if (!cMap || typeof cMap !== "object") return { found: false, rate: null, key: "" };
  const cClean = String(countryCode || "").trim().replace(/^\+/, "");
  const [dialCode] = splitCountryProvider(countryCode);
  const dClean = String(dialCode || "").trim().replace(/^\+/, "");
  const candidates = [cClean, dClean, String(countryCode || "").trim()].filter(Boolean);
  for (const cand of candidates) {
    if (cand in cMap) return { found: true, rate: Number(cMap[cand]), key: cand };
    const low = cand.toLowerCase();
    for (const [k, v] of Object.entries(cMap)) {
      if (String(k).toLowerCase() === low) return { found: true, rate: Number(v), key: k };
    }
  }
  return { found: false, rate: null, key: "" };
}
function getCountryRateInfo(walletConfig, service, countryCode) {
  const matched = findMatchedServiceRateObj(walletConfig, service);
  const globalRate = (matched && typeof matched === "object") ? Number(matched.global ?? 0.5) : 0.5;
  if (matched && typeof matched === "object" && countryCode && countryCode !== "AUTO") {
    const res = lookupCountryRateInMap(matched.country, countryCode);
    if (res.found) return { rate: res.rate, isCustom: true, globalRate, matchedKey: res.key };
  }
  return { rate: globalRate, isCustom: false, globalRate, matchedKey: "" };
}
function getRewardRate(walletConfig, service, countryCode, userData = null) {
  const sClean = String(service || "").trim().toLowerCase();
  // 1. Check VIP / Specific User Custom Service Rate
  if (userData?.custom_rates && typeof userData.custom_rates === "object") {
    for (const [uk, uv] of Object.entries(userData.custom_rates)) {
      if (uk.toLowerCase() === sClean && uv !== null && uv !== undefined) return Number(uv);
    }
  }
  // 2. Check VIP / Specific User Custom Global Rate
  if (userData?.custom_global_rate !== undefined && userData?.custom_global_rate !== null) {
    return Number(userData.custom_global_rate);
  }
  return getCountryRateInfo(walletConfig, service, countryCode).rate;
}
function getCountryNumberLimit(walletConfig, ccode = null) {
  const limits = walletConfig.country_number_limits || {};
  if (ccode) {
    const [dial] = splitCountryProvider(ccode);
    const cd = String(dial).replace(/^\+/, "").trim();
    const cc = String(ccode).replace(/^\+/, "").trim();
    if (cd in limits) return Math.max(1, parseInt(limits[cd], 10));
    if (cc in limits) return Math.max(1, parseInt(limits[cc], 10));
  }
  return Math.max(1, parseInt(walletConfig.default_number_limit ?? NUMBERS_PER_REQUEST, 10));
}
function isServiceCountryHidden(walletConfig, svc, ccode) {
  const hidden = walletConfig.hidden_numbers || {};
  const key = `${svc}|${ccode}`;
  const item = hidden[key];
  if (!item) return false;
  if ((item.unhide_at || 0) > 0 && nowTs() >= item.unhide_at) { delete hidden[key]; return false; }
  return true;
}
function isCountryHidden(walletConfig, ccode) {
  const hidden = walletConfig.hidden_numbers || {};
  const cStr = String(ccode);
  for (const [key, item] of Object.entries(hidden)) {
    let ic = String(item.country || ""), isvc = item.service || "";
    if (!ic && key.includes("|")) [isvc, ic] = key.split("|", 2);
    if (ic === cStr && isServiceCountryHidden(walletConfig, isvc, ic)) return true;
  }
  return false;
}

// Pure-JS zero-dependency ZIP + XLSX parser using Cloudflare Workers DecompressionStream
async function unzipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = {};
  let offset = 0;
  while (offset + 30 < bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const compMethod = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    const raw = bytes.subarray(dataStart, dataEnd);
    if (compMethod === 0) {
      files[name] = new TextDecoder().decode(raw);
    } else if (compMethod === 8) {
      try {
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        writer.write(raw);
        writer.close();
        const buf = await new Response(ds.readable).arrayBuffer();
        files[name] = new TextDecoder().decode(buf);
      } catch { /* skip corrupt */ }
    }
    offset = dataEnd;
  }
  return files;
}

async function extractNumbersFromXlsx(bytes) {
  const numbersList = [];
  const seen = new Set();
  try {
    const files = await unzipEntries(bytes);
    const sharedStrings = [];
    if (files["xl/sharedStrings.xml"]) {
      const siMatches = files["xl/sharedStrings.xml"].matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g);
      for (const m of siMatches) {
        const txt = m[1].replace(/<[^>]+>/g, "");
        sharedStrings.push(txt);
      }
    }
    for (const [fname, xml] of Object.entries(files)) {
      if (!fname.startsWith("xl/worksheets/sheet")) continue;
      const cellMatches = xml.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g);
      for (const cm of cellMatches) {
        const attrs = cm[1];
        const inner = cm[2];
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        if (!vMatch) continue;
        let val = vMatch[1];
        if (/t=["']s["']/.test(attrs)) {
          const idx = parseInt(val, 10);
          val = sharedStrings[idx] || "";
        }
        let valStr = String(val).trim();
        const cleaned = valStr.replace(/[^\d+]/g, "");
        if (cleaned.replace(/\+/g, "").length >= 5) {
          if (!valStr.startsWith("+") && !valStr.startsWith("0")) valStr = "+" + valStr;
          if (!seen.has(valStr)) { seen.add(valStr); numbersList.push(valStr); }
        }
      }
    }
  } catch (e) { console.error("XLSX parse error:", e); }
  return numbersList;
}

function extractNumbersFromText(text) {
  const out = [], seen = new Set();
  for (const line of String(text || "").split(/[\r\n,;]+/)) {
    let val = line.trim();
    const cleaned = val.replace(/[^\d+]/g, "");
    if (cleaned.replace(/\+/g, "").length >= 5) {
      if (!val.startsWith("+") && !val.startsWith("0")) val = "+" + val;
      if (!seen.has(val)) { seen.add(val); out.push(val); }
    }
  }
  return out;
}

function extractOtpCode(text, candNumbers = null) {
  if (!text) return null;
  const skip = new Set();
  if (candNumbers) {
    for (const cn of candNumbers) {
      const cl = String(cn).replace(/[^\d]/g, "");
      if (cl) { skip.add(cl); if (cl.length >= 6) skip.add(cl.slice(-6)); if (cl.length >= 4) skip.add(cl.slice(-4)); }
    }
  }
  for (const pat of OTP_PATTERNS) {
    const m = pat.exec(text);
    if (m && m[1]) {
      const code = m[1].replace(/[^\d]/g, "");
      if (code.length >= 4 && code.length <= 8 && !skip.has(code)) return code;
    }
  }
  return null;
}

const NUMBER_PATTERNS_G = NUMBER_PATTERNS.map((pat) => new RegExp(pat.source, pat.flags.includes("g") ? pat.flags : pat.flags + "g"));
function extractNumberCandidates(text) {
  if (!text) return [];
  const cands = [], seen = new Set();
  for (const pat of NUMBER_PATTERNS_G) {
    for (const m of text.matchAll(pat)) {
      const raw = (m[1] || m[0] || "").trim();
      if (raw.replace(/[^\d]/g, "").length >= 4 && !seen.has(raw)) { seen.add(raw); cands.push(raw); }
    }
  }
  return cands;
}

function extractSmsBody(rawText) {
  if (!rawText) return "";
  for (const line of String(rawText).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (/(?:code|otp|verification|pin|facebook|whatsapp|telegram|google|instagram|tiktok)/i.test(line) && /\d{4,8}/.test(line)) return line;
  }
  return rawText.slice(0, 300);
}

function isSuperAdmin(userId, env) { return userId != null && String(userId) === String(env.ADMIN_ID || "5806585314").trim(); }
function isAdminUser(userId, env, walletConfig) { return userId != null && (isSuperAdmin(userId, env) || String(userId) in (walletConfig?.sub_admins || {})); }
function hasPermission(userId, perm, env, walletConfig) {
  if (isSuperAdmin(userId, env)) return true;
  const perms = walletConfig?.sub_admins?.[String(userId)]?.permissions || [];
  return perms.includes(perm) || perms.includes("all");
}

// ============ 3. TELEGRAM API WRAPPER & BUTTONS ============
const _DANGER_BTN_ICONS = ["🔙", "❌", "🗑", "⛔", "🚫", "🔴", "পিছনে", "বাতিল", "মুছুন", "বন্ধ"];
const _DANGER_BTN_CBS = ["_del", "del_", "_back", "back_", "cancel", "_remove", "remove_", "_reject", "reject_", "_ban", "_clear", "noop"];
const _SUCCESS_BTN_ICONS = ["✅", "🟢", "🎁", "💵", "💰", "➕", "নিশ্চিত", "ক্লেইম", "উত্তোলন", "𝐆𝐞𝐭 𝐍𝐮𝐦𝐛𝐞𝐫"];
const _SUCCESS_BTN_CBS = ["confirm", "claim", "approve", "save", "withdraw", "get_", "add_", "check_join"];
const _DANGER_BTN_RE = /\b(?:back|cancel|delete|remove|reject|ban|clear|reset|close|off|disable|no numbers)\b/i;
const _SUCCESS_BTN_RE = /\b(?:confirm|claim|approve|accept|save|add|create|withdraw|get number|pay|enable|start|yes)\b/i;
function autoClassifyButtonStyle(text, cb = null) {
  if (!text) return "primary";
  const tStr = String(text), tLow = tStr.toLowerCase(), cLow = String(cb || "").toLowerCase();
  if (_DANGER_BTN_ICONS.some((i) => tLow.includes(i) || tStr.includes(i))) return "danger";
  if (_DANGER_BTN_RE.test(tStr) && !/\badd\/remove\b/i.test(tStr)) return "danger";
  if (_DANGER_BTN_CBS.some((i) => cLow.includes(i))) return "danger";
  const cleanNum = tStr.replace(/[^\d+]/g, "");
  if (cleanNum.startsWith("+") || (/^\d+$/.test(cleanNum) && cleanNum.length >= 7)) return "success";
  if (_SUCCESS_BTN_ICONS.some((i) => tLow.includes(i) || tStr.includes(i))) return "success";
  if (_SUCCESS_BTN_RE.test(tStr)) return "success";
  if (_SUCCESS_BTN_CBS.some((i) => cLow.includes(i))) return "success";
  return "primary";
}

const _btnRawText = new WeakMap();
const _stripEmojiCache = new Map();
function stripLeadingEmojis(str) {
  const s = String(str || "");
  if (_stripEmojiCache.has(s)) return _stripEmojiCache.get(s);
  const res = s.replace(/^[\s\uFE0F\u200D]*(?:(?:[\u{1F1E6}-\u{1F1FF}]{2})|(?:\p{Extended_Pictographic}[\uFE0F\u20E3]?(?:\u200D\p{Extended_Pictographic}[\uFE0F\u20E3]?)*)|[\u2600-\u27BF\u2300-\u23FF\u2B00-\u2BFF]|\d\uFE0F?\u20E3)+[\s\uFE0F\u200D]*/gu, "").trim();
  if (_stripEmojiCache.size >= 500) _stripEmojiCache.clear();
  _stripEmojiCache.set(s, res);
  return res;
}
function btn(text, opts = {}) {
  const rawText = String(text);
  const style = opts.style || autoClassifyButtonStyle(rawText, opts.callback_data);
  const allowCustom = globalThis._useCustomEmojis !== false && !globalThis._disableBtnCustomEmojis;
  const emojiId = opts.icon_custom_emoji_id ? String(opts.icon_custom_emoji_id) : "";
  const isBadEmoji = emojiId && globalThis._badBtnEmojiIds?.has(emojiId);
  const hasCustom = allowCustom && Boolean(emojiId) && !isBadEmoji;
  const finalText = hasCustom ? (stripLeadingEmojis(rawText) || rawText) : rawText;
  const b = { text: finalText };
  if (!globalThis._disableBtnStyle && style) b.style = style;
  if (opts.callback_data !== undefined) b.callback_data = String(opts.callback_data);
  if (opts.url !== undefined) b.url = String(opts.url);
  if (opts.web_app !== undefined) b.web_app = opts.web_app;
  if (opts.copy_text !== undefined) b.copy_text = typeof opts.copy_text === "string" ? { text: opts.copy_text } : opts.copy_text;
  if (hasCustom) {
    b.icon_custom_emoji_id = emojiId;
    _btnRawText.set(b, rawText);
  }
  return b;
}
function ikb(rows) { return { inline_keyboard: rows }; }
function rkb(rows) {
  const stripStyle = Boolean(globalThis._disableBtnStyle);
  return {
    keyboard: rows.map((r) => r.map((x) => {
      if (typeof x === "string") return { text: x };
      if (stripStyle && x?.style) { const { style, ...rest } = x; return rest; }
      return x;
    })),
    resize_keyboard: true,
  };
}

class TelegramAPI {
  constructor(token) { this.token = token; this.baseUrl = `https://api.telegram.org/bot${token}`; }
  async call(method, payload = {}) {
    const post = async (bodyObj) => {
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tmr = ac ? setTimeout(() => ac.abort(), 4500) : null;
      try {
        const res = await fetch(`${this.baseUrl}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyObj), ...(ac ? { signal: ac.signal } : {}) });
        return await res.json().catch(() => ({ ok: false }));
      } catch {
        return { ok: false };
      } finally {
        if (tmr) clearTimeout(tmr);
      }
    };
    const stripTgEmojiTags = (s) => String(s || "").replace(/<tg-emoji[^>]*>([\s\S]*?)<\/tg-emoji>/gi, "$1");
    const stripKb = (rm, dropStyle = false, dropAllEmojis = true) => {
      if (!rm) return rm;
      const out = { ...rm };
      if (rm.inline_keyboard) {
        out.inline_keyboard = rm.inline_keyboard.map((row) => row.map((btnObj) => {
          const eid = btnObj.icon_custom_emoji_id ? String(btnObj.icon_custom_emoji_id) : "";
          const bad = dropAllEmojis || (eid && globalThis._badBtnEmojiIds?.has(eid));
          const b = { ...btnObj };
          if (dropStyle) delete b.style;
          if (bad && b.icon_custom_emoji_id) {
            delete b.icon_custom_emoji_id;
            b.text = _btnRawText.get(btnObj) || b.text;
          }
          return b;
        }));
      }
      if (dropStyle && rm.keyboard) {
        out.keyboard = rm.keyboard.map((row) => row.map((btnObj) => {
          if (!btnObj || typeof btnObj !== "object" || !btnObj.style) return btnObj;
          const { style, ...rest } = btnObj;
          return rest;
        }));
      }
      return out;
    };
    let cleanPayload = payload;
    if (method === "sendMessage" || method === "editMessageText") {
      let nextText = payload.text;
      let nextRm = payload.reply_markup;
      if (globalThis._disableTgEmojiTags && typeof nextText === "string" && nextText.includes("<tg-emoji")) {
        nextText = stripTgEmojiTags(nextText);
      }
      if (nextRm && (globalThis._disableBtnStyle || globalThis._badBtnEmojiIds?.size)) {
        nextRm = stripKb(nextRm, Boolean(globalThis._disableBtnStyle), false);
      }
      if (nextText !== payload.text || nextRm !== payload.reply_markup) {
        cleanPayload = { ...payload, ...(nextText !== payload.text ? { text: nextText } : {}), ...(nextRm !== payload.reply_markup ? { reply_markup: nextRm } : {}) };
      }
    }
    let r = await post(cleanPayload);
    if (!r?.ok && (method === "sendMessage" || method === "editMessageText")) {
      const desc = String(r?.description || "").toLowerCase();
      // Only run formatting fallbacks for HTTP 400 Bad Request (never retry 403/429/network timeouts or unchanged edits)
      if (Number(r?.error_code) !== 400 || desc.includes("not modified")) return r;
      const kbEmojiIds = [];
      if (cleanPayload?.reply_markup?.inline_keyboard) {
        for (const row of cleanPayload.reply_markup.inline_keyboard) {
          for (const b of row) if (b?.icon_custom_emoji_id) kbEmojiIds.push(String(b.icon_custom_emoji_id));
        }
      }
      if (cleanPayload?.reply_markup && (desc.includes("emoji") || desc.includes("button") || desc.includes("style") || desc.includes("document") || desc.includes("bad request"))) {
        const dropStyle = desc.includes("style");
        const hasTgEmoji = typeof cleanPayload.text === "string" && /<tg-emoji/i.test(cleanPayload.text);
        const stripTextOnFirst = hasTgEmoji && desc.includes("emoji") && !desc.includes("button");
        r = await post({
          ...cleanPayload,
          ...(stripTextOnFirst ? { text: stripTgEmojiTags(cleanPayload.text) } : {}),
          reply_markup: stripKb(cleanPayload.reply_markup, dropStyle, true),
        });
        if (r?.ok) {
          if (dropStyle) globalThis._disableBtnStyle = true;
          if (stripTextOnFirst) globalThis._disableTgEmojiTags = true;
          if (kbEmojiIds.length && (desc.includes("emoji") || desc.includes("document") || desc.includes("bad request"))) {
            const badSet = globalThis._badBtnEmojiIds || (globalThis._badBtnEmojiIds = new Set());
            for (const eid of kbEmojiIds) badSet.add(eid);
          }
        } else {
          r = await post({ ...cleanPayload, text: stripTgEmojiTags(cleanPayload.text), reply_markup: stripKb(cleanPayload.reply_markup, true, true) });
          if (r?.ok) {
            if (dropStyle || desc.includes("style")) globalThis._disableBtnStyle = true;
            if (hasTgEmoji) globalThis._disableTgEmojiTags = true;
            if (kbEmojiIds.length) {
              const badSet = globalThis._badBtnEmojiIds || (globalThis._badBtnEmojiIds = new Set());
              for (const eid of kbEmojiIds) badSet.add(eid);
            }
          }
        }
      }
      if (!r?.ok && /<tg-emoji/i.test(String(cleanPayload.text || ""))) {
        r = await post({ ...cleanPayload, text: stripTgEmojiTags(cleanPayload.text), ...(cleanPayload.reply_markup ? { reply_markup: stripKb(cleanPayload.reply_markup, false, true) } : {}) });
        if (r?.ok) globalThis._disableTgEmojiTags = true;
      }
      if (!r?.ok && cleanPayload.parse_mode) {
        const plain = { ...cleanPayload, text: stripTgEmojiTags(cleanPayload.text) };
        delete plain.parse_mode;
        if (plain.reply_markup) plain.reply_markup = stripKb(plain.reply_markup, true, true);
        r = await post(plain);
      }
    }
    return r;
  }
  sendMessage(chatId, text, opts = {}) {
    return this.call("sendMessage", { chat_id: chatId, text: String(text), parse_mode: opts.parse_mode ?? "HTML", ...(opts.reply_markup ? { reply_markup: opts.reply_markup } : {}), ...(opts.disable_web_page_preview ? { disable_web_page_preview: true } : {}) });
  }
  editMessageText(chatId, messageId, text, opts = {}) {
    return this.call("editMessageText", { chat_id: chatId, message_id: messageId, text: String(text), parse_mode: opts.parse_mode ?? "HTML", ...(opts.reply_markup ? { reply_markup: opts.reply_markup } : {}) });
  }
  async safeEditMessage(chatId, messageId, text, replyMarkup = null, parseMode = "HTML") {
    const res = await this.editMessageText(chatId, messageId, text, { reply_markup: replyMarkup, parse_mode: parseMode });
    if (!res.ok) {
      const d = (res.description || "").toLowerCase();
      if (d.includes("not modified")) return res;
      if (d.includes("no text") || d.includes("can't be edited")) return this.sendMessage(chatId, text, { reply_markup: replyMarkup, parse_mode: parseMode });
    }
    return res;
  }
  deleteMessage(chatId, messageId) { return this.call("deleteMessage", { chat_id: chatId, message_id: messageId }); }
  answerCallbackQuery(id, text = null) { return this.call("answerCallbackQuery", { callback_query_id: id, ...(text ? { text: String(text).slice(0, 200) } : {}) }); }
  getChatMember(chatId, userId) { return this.call("getChatMember", { chat_id: chatId, user_id: Number(userId) || userId }); }
  getChat(chatId) { return this.call("getChat", { chat_id: chatId }); }
  getMe() { return this.call("getMe", {}); }
  getStickerSet(name) { return this.call("getStickerSet", { name: String(name || "").trim() }); }
  getFile(fileId) { return this.call("getFile", { file_id: fileId }); }
  async downloadFile(filePath) {
    const res = await fetch(`https://api.telegram.org/file/bot${this.token}/${filePath}`);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  async sendDocument(chatId, bytes, filename, caption = "", replyMarkup = null) {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    form.append("document", new Blob([bytes]), filename);
    if (caption) { form.append("caption", caption); form.append("parse_mode", "HTML"); }
    if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));
    const res = await fetch(`${this.baseUrl}/sendDocument`, { method: "POST", body: form });
    return res.json().catch(() => ({ ok: false }));
  }
  async copyMessage(chatId, fromChatId, messageId, opts = {}) {
    const payload = { chat_id: chatId, from_chat_id: fromChatId, message_id: messageId, ...(opts.reply_markup ? { reply_markup: opts.reply_markup } : {}) };
    let r = await this.call("copyMessage", payload);
    if (!r?.ok && payload.reply_markup) {
      r = await this.call("copyMessage", { chat_id: chatId, from_chat_id: fromChatId, message_id: messageId });
    }
    return r;
  }
}

// ============ 4. D1 DATABASE LAYER ============
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, name TEXT DEFAULT '', username TEXT DEFAULT '', joined INTEGER DEFAULT 0, last_seen INTEGER DEFAULT 0, balance REAL DEFAULT 0.0, referred_by TEXT, referral_count INTEGER DEFAULT 0, referral_earnings REAL DEFAULT 0.0, referred_users TEXT DEFAULT '[]', service TEXT DEFAULT 'Facebook', country TEXT DEFAULT '', pending_action TEXT, wallets TEXT DEFAULT '{}', otps TEXT DEFAULT '[]', auto_withdraw_history TEXT DEFAULT '{}', extra TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS numbers (id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT NOT NULL, country_key TEXT NOT NULL, number TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_numbers_svc_country ON numbers(service, country_key, id)`,
  `CREATE INDEX IF NOT EXISTS idx_numbers_num ON numbers(number)`,
  `CREATE TABLE IF NOT EXISTS sold (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL, clean_number TEXT NOT NULL, service TEXT DEFAULT 'Facebook', country TEXT DEFAULT '', user_id TEXT NOT NULL, ts INTEGER NOT NULL, expires_at INTEGER, last_6 TEXT, last_4 TEXT, last_3 TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_sold_clean ON sold(clean_number)`,
  `CREATE INDEX IF NOT EXISTS idx_sold_last6 ON sold(last_6)`,
  `CREATE INDEX IF NOT EXISTS idx_sold_last4 ON sold(last_4)`,
  `CREATE INDEX IF NOT EXISTS idx_sold_user_exp ON sold(user_id, expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_sold_exp ON sold(expires_at)`,
  `CREATE TABLE IF NOT EXISTS otp_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, country TEXT, service TEXT, user_id TEXT, inbox INTEGER DEFAULT 0, number TEXT, code TEXT, sms TEXT, digits INTEGER DEFAULT 0, lang TEXT, duplicate INTEGER DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS idx_otp_events_ts ON otp_events(ts)`,
  `CREATE INDEX IF NOT EXISTS idx_otp_events_inbox_ts ON otp_events(inbox, ts)`,
  `CREATE INDEX IF NOT EXISTS idx_otp_events_user_inbox ON otp_events(user_id, inbox)`,
  `CREATE TABLE IF NOT EXISTS withdrawals (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, method TEXT, amount REAL DEFAULT 0.0, account TEXT, status TEXT, ts INTEGER, type TEXT, extra TEXT DEFAULT '{}')`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_user_ts ON withdrawals(user_id, ts)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawals_status_ts ON withdrawals(status, ts)`,
  `CREATE TABLE IF NOT EXISTS filtered_numbers (clean TEXT PRIMARY KEY, number TEXT, ts INTEGER, service TEXT, country TEXT, code TEXT)`,
  `CREATE TABLE IF NOT EXISTS seen_api_msgs (msg_key TEXT PRIMARY KEY, ts INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS support_map (msg_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER DEFAULT 0)`,
];

const _cloneFast = (v) => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const _hydratedCfgs = new WeakSet();
class BotDB {
  constructor(d1) { this.d1 = d1; this._cache = new Map(); this._userCache = new Map(); }
  async initSchema() {
    for (const sql of SCHEMA_STATEMENTS) await this.d1.prepare(sql).run();
    globalThis._extraIdxReady = true;
  }
  async ensureExtraIndexes() {
    if (globalThis._extraIdxReady) return;
    globalThis._extraIdxReady = true;
    try {
      await this.d1.batch([
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_numbers_num ON numbers(number)"),
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_sold_exp ON sold(expires_at)"),
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_otp_events_inbox_ts ON otp_events(inbox, ts)"),
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_otp_events_user_inbox ON otp_events(user_id, inbox)"),
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_withdrawals_user_ts ON withdrawals(user_id, ts)"),
        this.d1.prepare("CREATE INDEX IF NOT EXISTS idx_withdrawals_status_ts ON withdrawals(status, ts)"),
      ]);
    } catch { globalThis._extraIdxReady = false; }
  }
  async preloadCore(uid = null, needSummary = false) {
    const now = Date.now();
    const mem = globalThis._kvMemCache;
    const memValid = mem && (now - mem.ts < 30000);
    const uCache = globalThis._userMemCache || (globalThis._userMemCache = new Map());
    const uKey = uid ? String(uid) : "";
    const uCached = uKey ? uCache.get(uKey) : null;
    const uValid = uCached && (now - uCached.ts < 10000);
    const sumValid = !needSummary || (globalThis._numSummaryCache && (now - globalThis._numSummaryCache.ts < 10000));
    if (memValid) {
      for (const [k, v] of Object.entries(mem.data)) {
        if (k !== "numbers_summary_v2" || sumValid) this._cache.set(k, v);
      }
      const ops = [];
      if (uKey && !uValid) ops.push(this.d1.prepare("SELECT * FROM users WHERE uid = ?").bind(uKey).first());
      else if (uKey) this._userCache.set(uKey, uCached.u);
      if (!sumValid) {
        ops.push(this.d1.prepare("SELECT value FROM kv_store WHERE key = 'numbers_summary_v2'").first());
      }
      if (!ops.length) return;
      const resArr = await Promise.all(ops);
      let idx = 0;
      if (uKey && !uValid) {
        const u = this._rowToUser(resArr[idx++]);
        this._userCache.set(uKey, u);
        uCache.set(uKey, { ts: now, u });
      }
      if (!sumValid) {
        const kvRow = resArr[idx];
        if (kvRow?.value) {
          try {
            const parsed = JSON.parse(kvRow.value);
            if (parsed && typeof parsed === "object") {
              this._cache.set("numbers_summary_v2", parsed);
              mem.data.numbers_summary_v2 = parsed;
              globalThis._numSummaryCache = { ts: now, data: parsed };
            }
          } catch {}
        }
        if (!globalThis._numSummaryCache || (now - globalThis._numSummaryCache.ts >= 10000)) await this.getAllNumbersSummary(true);
      }
      return;
    }
    const kvPromise = this.d1.prepare("SELECT key, value FROM kv_store WHERE key IN ('wallet_config', 'platforms', 'providers', 'numbers_summary_v2')").all();
    const userPromise = (uKey && !uValid) ? this.d1.prepare("SELECT * FROM users WHERE uid = ?").bind(uKey).first() : Promise.resolve(null);
    const [kvRes, uRow] = await Promise.all([kvPromise, userPromise]);
    const memData = {};
    for (const row of kvRes?.results || []) {
      try { const p = JSON.parse(row.value); this._cache.set(row.key, p); memData[row.key] = p; } catch {}
    }
    if (!this._cache.has("wallet_config")) { const d = _cloneFast(DEFAULT_WALLET_CONFIG); this._cache.set("wallet_config", d); memData.wallet_config = d; }
    if (!this._cache.has("platforms")) { const d = _cloneFast(DEFAULT_PLATFORMS); this._cache.set("platforms", d); memData.platforms = d; }
    if (!this._cache.has("providers")) { this._cache.set("providers", ["RX SMS"]); memData.providers = ["RX SMS"]; }
    globalThis._kvMemCache = { ts: now, data: memData };
    if (memData.numbers_summary_v2 && typeof memData.numbers_summary_v2 === "object") {
      globalThis._numSummaryCache = { ts: now, data: memData.numbers_summary_v2 };
    } else if (needSummary) {
      await this.getAllNumbersSummary(true);
    }
    if (uKey) {
      const u = uValid ? uCached.u : this._rowToUser(uRow);
      this._userCache.set(uKey, u);
      if (!uValid) uCache.set(uKey, { ts: now, u });
    }
    if (uCache.size > 1000) {
      const firstKey = uCache.keys().next().value;
      if (firstKey !== undefined) uCache.delete(firstKey);
    }
  }
  async getKV(key, fallback = null) {
    if (this._cache.has(key)) return this._cache.get(key);
    const row = await this.d1.prepare("SELECT value FROM kv_store WHERE key = ?").bind(key).first();
    if (!row) {
      if (fallback !== null) { const c = _cloneFast(fallback); this._cache.set(key, c); return c; }
      return null;
    }
    try { const p = JSON.parse(row.value); this._cache.set(key, p); return p; } catch { return fallback; }
  }
  async setKV(key, val) {
    this._cache.set(key, val);
    if (globalThis._kvMemCache?.data) {
      globalThis._kvMemCache.data[key] = val;
      if (key === "wallet_config" || key === "platforms" || key === "providers") globalThis._kvMemCache.ts = Date.now();
    }
    await this.d1.prepare("INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").bind(key, JSON.stringify(val), nowTs()).run();
  }
  async getFreshWalletConfig() {
    this._cache.delete("wallet_config");
    if (globalThis._kvMemCache?.data) delete globalThis._kvMemCache.data.wallet_config;
    return this.getWalletConfig();
  }
  async getWalletConfig() {
    const cfg = await this.getKV("wallet_config", DEFAULT_WALLET_CONFIG);
    if (!_hydratedCfgs.has(cfg)) {
      for (const [k, v] of Object.entries(DEFAULT_WALLET_CONFIG)) if (cfg[k] === undefined) cfg[k] = _cloneFast(v);
      if (!cfg.num_limit_explicit && Number(cfg.default_number_limit) === 3) cfg.default_number_limit = NUMBERS_PER_REQUEST;
      if (!cfg.ts_window_60_init) cfg.live_traffic_window = 60;
      if (Array.isArray(cfg.custom_countries)) {
        for (const c of cfg.custom_countries) if (c?.code && c?.name) COUNTRY_MAP[String(c.code)] = c.name;
      }
      _hydratedCfgs.add(cfg);
    }
    globalThis._useCustomEmojis = cfg?.use_custom_emojis !== false;
    globalThis._dualCurrencyEnabled = cfg?.dual_currency_enabled !== false;
    return cfg;
  }
  saveWalletConfig(cfg) {
    if (Array.isArray(cfg?.custom_countries)) {
      for (const c of cfg.custom_countries) if (c?.code && c?.name) COUNTRY_MAP[String(c.code)] = c.name;
    }
    _flagUnicodeCache.clear();
    _flagEidCache.clear();
    _isoCache.clear();
    _hydratedCfgs.add(cfg);
    globalThis._useCustomEmojis = cfg?.use_custom_emojis !== false;
    globalThis._dualCurrencyEnabled = cfg?.dual_currency_enabled !== false;
    globalThis._lbBoardCache = null;
    globalThis._trafficApiCache = null;
    return this.setKV("wallet_config", cfg);
  }
  getPlatforms() { return this.getKV("platforms", DEFAULT_PLATFORMS); }
  savePlatforms(p) { return this.setKV("platforms", p); }
  getProviders() { return this.getKV("providers", ["RX SMS"]); }
  saveProviders(p) { return this.setKV("providers", p); }
  async getMethodLibrary(walletConfig = null) {
    if (!this._cache.has("method_library")) {
      const mc = globalThis._methodLibCache;
      if (mc && (Date.now() - mc.ts < 60000)) this._cache.set("method_library", mc.data);
    }
    let list = await this.getKV("method_library", null);
    if (!Array.isArray(list)) {
      list = Array.isArray(walletConfig?.custom_method_videos) ? _cloneFast(walletConfig.custom_method_videos) : [];
    }
    globalThis._methodLibCache = { ts: Date.now(), data: list };
    return list;
  }
  getFreshMethodLibrary(walletConfig = null) {
    this._cache.delete("method_library");
    globalThis._methodLibCache = null;
    return this.getMethodLibrary(walletConfig);
  }
  saveMethodLibrary(list) {
    const clean = Array.isArray(list) ? list : [];
    this._cache.set("method_library", clean);
    globalThis._methodLibCache = { ts: Date.now(), data: clean };
    return this.setKV("method_library", clean);
  }
  async updateMethodLibraryAtomic(walletConfig = null, mutatorFn) {
    return withKeyLock("method_library", async () => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const row = await this.d1.prepare("SELECT value FROM kv_store WHERE key = 'method_library'").first();
        let list = null;
        if (row && typeof row.value === "string") {
          try { list = JSON.parse(row.value); } catch {}
        }
        if (!Array.isArray(list)) {
          list = Array.isArray(walletConfig?.custom_method_videos) ? _cloneFast(walletConfig.custom_method_videos) : [];
        }
        const working = _cloneFast(list);
        const res = await mutatorFn(working);
        const nextJson = JSON.stringify(working);
        const ts = nowTs();
        if (row) {
          const upd = await this.d1.prepare("UPDATE kv_store SET value = ?, updated_at = ? WHERE key = 'method_library' AND value = ?").bind(nextJson, ts, row.value).run();
          if (Number(upd?.meta?.changes || 0) > 0) {
            this._cache.set("method_library", working);
            globalThis._methodLibCache = { ts: Date.now(), data: working };
            return { list: working, res };
          }
        } else {
          const ins = await this.d1.prepare("INSERT OR IGNORE INTO kv_store (key, value, updated_at) VALUES ('method_library', ?, ?)").bind(nextJson, ts).run();
          if (Number(ins?.meta?.changes || 0) > 0) {
            this._cache.set("method_library", working);
            globalThis._methodLibCache = { ts: Date.now(), data: working };
            return { list: working, res };
          }
        }
      }
      const fallback = await this.getFreshMethodLibrary(walletConfig);
      const res = await mutatorFn(fallback);
      await this.saveMethodLibrary(fallback);
      return { list: fallback, res };
    });
  }
  async getLeaderboard() {
    if (!this._cache.has("leaderboard")) {
      const lc = globalThis._lbKvCache;
      if (lc && (Date.now() - lc.ts < 60000)) this._cache.set("leaderboard", lc.data);
    }
    const lb = await this.getKV("leaderboard", DEFAULT_LEADERBOARD);
    globalThis._lbKvCache = { ts: Date.now(), data: lb };
    if (!lb.daily_stats) lb.daily_stats = {};
    if (!lb.daily_payouts) lb.daily_payouts = {};
    if (!lb.daily_service_payouts) lb.daily_service_payouts = {};
    if (!lb.history) lb.history = {};
    if (!lb.claims) lb.claims = {};
    if (!lb.settings) lb.settings = _cloneFast(DEFAULT_LEADERBOARD.settings);
    return lb;
  }
  async getFreshLeaderboard() {
    this._cache.delete("leaderboard");
    globalThis._lbKvCache = null;
    return this.getLeaderboard();
  }
  saveLeaderboard(lb) {
    globalThis._lbBoardCache = null;
    globalThis._lbApiCacheMap = null;
    globalThis._lbKvCache = { ts: Date.now(), data: lb };
    return this.setKV("leaderboard", lb);
  }
  async getBulkRequests() { const arr = await this.getKV("bulk_requests", []); return Array.isArray(arr) ? arr : []; }
  saveBulkRequests(list) { return this.setKV("bulk_requests", Array.isArray(list) ? list : []); }

  _rowToUser(row) {
    if (!row) return null;
    const extra = JSON.parse(row.extra || "{}");
    return {
      ...extra, uid: row.uid, name: row.name || "", username: row.username || "",
      joined: row.joined || 0, last_seen: row.last_seen || 0, balance: Number(row.balance || 0),
      referred_by: row.referred_by || null, referral_count: Number(row.referral_count || 0),
      referral_earnings: Number(row.referral_earnings || 0), referred_users: JSON.parse(row.referred_users || "[]"),
      service: row.service || "Facebook", country: row.country || "",
      pending_action: row.pending_action ? JSON.parse(row.pending_action) : null,
      wallets: JSON.parse(row.wallets || "{}"), otps: JSON.parse(row.otps || "{}"),
      auto_withdraw_history: JSON.parse(row.auto_withdraw_history || "{}"),
    };
  }
  async getFreshUser(uid) {
    const k = String(uid);
    this._userCache.delete(k);
    if (globalThis._userMemCache) globalThis._userMemCache.delete(k);
    return this.getUser(k);
  }
  async getUser(uid) {
    const k = String(uid);
    if (this._userCache.has(k)) return this._userCache.get(k);
    const uCache = globalThis._userMemCache;
    const uc = uCache?.get(k);
    if (uc && (Date.now() - uc.ts < 60000)) {
      this._userCache.set(k, uc.u);
      return uc.u;
    }
    const u = this._rowToUser(await this.d1.prepare("SELECT * FROM users WHERE uid = ?").bind(k).first());
    this._userCache.set(k, u);
    if (uCache) uCache.set(k, { ts: Date.now(), u });
    return u;
  }
  async getUsersBatch(uids = []) {
    const out = new Map();
    const uCache = globalThis._userMemCache || (globalThis._userMemCache = new Map());
    const nowMs = Date.now();
    const missing = [];
    for (const rawId of uids) {
      const k = String(rawId || "").trim();
      if (!k || out.has(k)) continue;
      if (this._userCache.has(k)) {
        out.set(k, this._userCache.get(k));
        continue;
      }
      const uc = uCache.get(k);
      if (uc && (nowMs - uc.ts < 60000)) {
        this._userCache.set(k, uc.u);
        out.set(k, uc.u);
        continue;
      }
      out.set(k, null);
      missing.push(k);
    }
    for (let i = 0; i < missing.length; i += 80) {
      const chunk = missing.slice(i, i + 80);
      const ph = chunk.map(() => "?").join(",");
      const res = await this.d1.prepare(`SELECT * FROM users WHERE uid IN (${ph})`).bind(...chunk).all();
      for (const row of (res?.results || [])) {
        const u = this._rowToUser(row);
        if (!u) continue;
        const uk = String(u.uid);
        this._userCache.set(uk, u);
        uCache.set(uk, { ts: nowMs, u });
        out.set(uk, u);
      }
    }
    return out;
  }
  async saveUser(uid, u) {
    const k = String(uid);
    if (u.otps && typeof u.otps === "object" && !Array.isArray(u.otps)) {
      const otpKeys = Object.keys(u.otps);
      if (otpKeys.length > 80) {
        otpKeys.sort((a, b) => Number(u.otps[b]?.time || 0) - Number(u.otps[a]?.time || 0));
        const trimmed = {};
        for (const ok of otpKeys.slice(0, 80)) trimmed[ok] = u.otps[ok];
        u.otps = trimmed;
      }
    }
    this._userCache.set(k, u);
    if (!globalThis._userMemCache) globalThis._userMemCache = new Map();
    globalThis._userMemCache.set(k, { ts: Date.now(), u });
    const known = new Set(["uid", "name", "username", "joined", "last_seen", "balance", "referred_by", "referral_count", "referral_earnings", "referred_users", "service", "country", "pending_action", "wallets", "otps", "auto_withdraw_history"]);
    const extra = {};
    for (const [k, v] of Object.entries(u)) if (!known.has(k)) extra[k] = v;
    await this.d1.prepare(`INSERT INTO users (uid, name, username, joined, last_seen, balance, referred_by, referral_count, referral_earnings, referred_users, service, country, pending_action, wallets, otps, auto_withdraw_history, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name, username=excluded.username, joined=excluded.joined, last_seen=excluded.last_seen, balance=excluded.balance, referred_by=excluded.referred_by, referral_count=excluded.referral_count, referral_earnings=excluded.referral_earnings, referred_users=excluded.referred_users, service=excluded.service, country=excluded.country, pending_action=excluded.pending_action, wallets=excluded.wallets, otps=excluded.otps, auto_withdraw_history=excluded.auto_withdraw_history, extra=excluded.extra`)
      .bind(String(uid), u.name || "", u.username || "", u.joined || 0, u.last_seen || 0, Number(u.balance || 0), u.referred_by ? String(u.referred_by) : null, Number(u.referral_count || 0), Number(u.referral_earnings || 0), JSON.stringify(u.referred_users || []), u.service || "Facebook", u.country || "", u.pending_action ? JSON.stringify(u.pending_action) : null, JSON.stringify(u.wallets || {}), JSON.stringify(u.otps || {}), JSON.stringify(u.auto_withdraw_history || {}), JSON.stringify(extra)).run();
  }
  async getAllUsers() { const { results } = await this.d1.prepare("SELECT * FROM users").all(); const m = {}; for (const r of results || []) m[r.uid] = this._rowToUser(r); return m; }
  async getAllUserIds() { const { results } = await this.d1.prepare("SELECT uid FROM users").all(); return (results || []).map((r) => r.uid); }
  async countUsers() { const r = await this.d1.prepare("SELECT COUNT(*) as cnt FROM users").first(); return r ? r.cnt : 0; }
  async findUsers(query) {
    const q = `%${query.replace(/^@/, "").toLowerCase()}%`;
    const { results } = await this.d1.prepare("SELECT * FROM users WHERE uid = ? OR LOWER(username) LIKE ? OR LOWER(name) LIKE ? LIMIT 20").bind(query, q, q).all();
    return (results || []).map((r) => this._rowToUser(r));
  }

  _invalidateNumCache() { globalThis._numSummaryCache = null; globalThis._trafficApiCache = null; }
  async getCountryCounts(svc) {
    const sum = await this.getAllNumbersSummary();
    return sum[svc] || {};
  }
  async getAllNumbersSummary(forceFresh = false) {
    const now = Date.now(), c = globalThis._numSummaryCache;
    if (!forceFresh && c && now - c.ts < 10000) return c.data;
    if (!forceFresh) {
      this._cache.delete("numbers_summary_v2");
      const kvSum = await this.getKV("numbers_summary_v2", null);
      if (kvSum && typeof kvSum === "object" && !Array.isArray(kvSum)) {
        globalThis._numSummaryCache = { ts: now, data: kvSum };
        return kvSum;
      }
    }
    const { results } = await this.d1.prepare("SELECT service, country_key, COUNT(*) as cnt FROM numbers GROUP BY service, country_key").all();
    const out = {};
    for (const r of results || []) {
      if (Number(r.cnt || 0) <= 0) continue;
      if (!out[r.service]) out[r.service] = {};
      out[r.service][r.country_key] = r.cnt;
    }
    globalThis._numSummaryCache = { ts: now, data: out };
    if (globalThis._kvMemCache?.data) globalThis._kvMemCache.data.numbers_summary_v2 = out;
    await this.setKV("numbers_summary_v2", out).catch(() => {});
    return out;
  }
  async _updateNumSummary(mutatorFn, ctx = null) {
    const sum = _cloneFast(await this.getAllNumbersSummary(false));
    mutatorFn(sum);
    for (const [s, cmap] of Object.entries(sum)) {
      if (!cmap || typeof cmap !== "object") { delete sum[s]; continue; }
      for (const [c, cnt] of Object.entries(cmap)) {
        if (Number(cnt || 0) <= 0) delete cmap[c];
      }
      if (!Object.keys(cmap).length) delete sum[s];
    }
    globalThis._numSummaryCache = { ts: Date.now(), data: sum };
    if (globalThis._kvMemCache?.data) globalThis._kvMemCache.data.numbers_summary_v2 = sum;
    globalThis._trafficApiCache = null;
    const kvP = this.setKV("numbers_summary_v2", sum).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(kvP);
    else await kvP;
    return sum;
  }
  async countCountryStock(svc, cKey, cap = 101) {
    const r = await this.d1.prepare("SELECT COUNT(*) as cnt FROM (SELECT 1 FROM numbers WHERE service = ? AND country_key = ? LIMIT ?)").bind(svc, cKey, cap).first();
    return Number(r?.cnt || 0);
  }
  async getNumbersList(svc, cKey, limit = 1) {
    const { results } = await this.d1.prepare("SELECT number FROM numbers WHERE service = ? AND country_key = ? ORDER BY id ASC LIMIT ?").bind(svc, cKey, limit).all();
    return (results || []).map((r) => r.number);
  }
  async popNumbers(svc, cKey, count, ctx = null) {
    let poppedNums = null;
    try {
      const r = await this.d1.prepare("DELETE FROM numbers WHERE id IN (SELECT id FROM numbers WHERE service = ? AND country_key = ? ORDER BY id ASC LIMIT ?) RETURNING number").bind(svc, cKey, count).all();
      if (r && Array.isArray(r.results)) poppedNums = r.results.map((x) => x.number);
    } catch {}
    if (poppedNums === null) {
      const { results } = await this.d1.prepare("SELECT id, number FROM numbers WHERE service = ? AND country_key = ? ORDER BY id ASC LIMIT ?").bind(svc, cKey, count).all();
      if (!results || !results.length) {
        poppedNums = [];
      } else {
        const ids = results.map((r) => r.id);
        const delStmts = [];
        for (let i = 0; i < ids.length; i += 90) {
          const ch = ids.slice(i, i + 90);
          delStmts.push(this.d1.prepare(`DELETE FROM numbers WHERE id IN (${ch.map(() => "?").join(",")})`).bind(...ch));
        }
        if (delStmts.length === 1) await delStmts[0].run();
        else await this.d1.batch(delStmts);
        poppedNums = results.map((r) => r.number);
      }
    }
    if (!poppedNums.length || poppedNums.length < count) {
      await this._updateNumSummary((sum) => { if (sum?.[svc]) delete sum[svc][cKey]; }, ctx);
      return poppedNums;
    }
    const remExact = await this.countCountryStock(svc, cKey, 101);
    await this._updateNumSummary((sum) => {
      if (remExact <= 0) {
        if (sum?.[svc]) delete sum[svc][cKey];
      } else if (remExact < 101) {
        if (!sum[svc]) sum[svc] = {};
        sum[svc][cKey] = remExact;
      } else if (sum?.[svc]?.[cKey] !== undefined) {
        sum[svc][cKey] = Math.max(101, Number(sum[svc][cKey]) - poppedNums.length);
      } else {
        if (!sum[svc]) sum[svc] = {};
        sum[svc][cKey] = remExact;
      }
    }, ctx);
    return poppedNums;
  }
  async getTrafficHistory() {
    const h = await this.getKV("traffic_stock_history", {});
    return (h && typeof h === "object" && !Array.isArray(h)) ? h : {};
  }
  async _recordTrafficStockEntries(svc, countEntries = []) {
    const ns = normalizeServiceName(svc || "");
    if (!ns || !countEntries.length) return;
    const hist = await this.getTrafficHistory();
    const now = nowTs();
    let changed = false;
    for (const [cKey, cnt] of countEntries) {
      const addCnt = Math.max(0, Number(cnt || 0));
      const baseC = splitCountryProvider(cKey || "")[0] || String(cKey || "");
      if (!baseC || !addCnt) continue;
      const gKey = `${baseC}|${ns}`;
      const prev = hist[gKey] || { service: ns, country: baseC, added_count: 0, first_ts: 0, latest_ts: 0 };
      hist[gKey] = {
        service: ns,
        country: baseC,
        added_count: Number(prev.added_count || 0) + addCnt,
        first_ts: prev.first_ts ? Math.min(Number(prev.first_ts), now) : now,
        latest_ts: now,
      };
      changed = true;
    }
    if (!changed) return;
    const ks = Object.keys(hist);
    if (ks.length > 180) {
      ks.sort((a, b) => (hist[b]?.latest_ts || 0) - (hist[a]?.latest_ts || 0));
      for (const dk of ks.slice(180)) delete hist[dk];
    }
    await this.setKV("traffic_stock_history", hist);
  }
  async recordTrafficStock(svc, cKey, count = 0) {
    return this._recordTrafficStockEntries(svc, [[cKey, count]]);
  }
  async addNumbers(svc, cKey, list) {
    if (!list?.length) return 0;
    const stmt = this.d1.prepare("INSERT INTO numbers (service, country_key, number) VALUES (?, ?, ?)");
    for (let i = 0; i < list.length; i += 80) await this.d1.batch(list.slice(i, i + 80).map((n) => stmt.bind(svc, cKey, n)));
    await Promise.all([
      this.recordTrafficStock(svc, cKey, list.length).catch(() => {}),
      this._updateNumSummary((sum) => {
        if (!sum[svc]) sum[svc] = {};
        sum[svc][cKey] = Number(sum[svc][cKey] || 0) + list.length;
      }),
    ]);
    return list.length;
  }
  async addNumbersGrouped(svc, grouped) {
    const entries = Object.entries(grouped || {}).filter(([, list]) => Array.isArray(list) && list.length > 0);
    if (!entries.length) return 0;
    const stmt = this.d1.prepare("INSERT INTO numbers (service, country_key, number) VALUES (?, ?, ?)");
    const stmts = [];
    const counts = [];
    let total = 0;
    for (const [cKey, list] of entries) {
      counts.push([cKey, list.length]);
      total += list.length;
      for (const n of list) stmts.push(stmt.bind(svc, cKey, n));
    }
    for (let i = 0; i < stmts.length; i += 80) await this.d1.batch(stmts.slice(i, i + 80));
    await Promise.all([
      this._recordTrafficStockEntries(svc, counts).catch(() => {}),
      this._updateNumSummary((sum) => {
        if (!sum[svc]) sum[svc] = {};
        for (const [cKey, cnt] of counts) sum[svc][cKey] = Number(sum[svc][cKey] || 0) + cnt;
      }),
    ]);
    return total;
  }
  async removeNumbersByCountry(svc, cKey, ctx = null) {
    const r = await this.d1.prepare("DELETE FROM numbers WHERE service = ? AND country_key = ?").bind(svc, cKey).run();
    const chg = r.meta?.changes || 0;
    await this._updateNumSummary((sum) => { if (sum?.[svc]) delete sum[svc][cKey]; }, ctx);
    return chg;
  }
  async removeNumbersByCountries(svc, cKeys = [], ctx = null) {
    const uniq = [...new Set((cKeys || []).map((x) => String(x || "")).filter(Boolean))];
    if (!uniq.length) return 0;
    let totalChg = 0;
    for (let i = 0; i < uniq.length; i += 80) {
      const ch = uniq.slice(i, i + 80);
      const r = await this.d1.prepare(`DELETE FROM numbers WHERE service = ? AND country_key IN (${ch.map(() => "?").join(",")})`).bind(svc, ...ch).run();
      totalChg += Number(r?.meta?.changes || 0);
    }
    await this._updateNumSummary((sum) => {
      if (sum?.[svc]) for (const ck of uniq) delete sum[svc][ck];
    }, ctx);
    return totalChg;
  }
  async removeNumbersByService(svc, ctx = null) {
    const r = await this.d1.prepare("DELETE FROM numbers WHERE service = ?").bind(svc).run();
    const chg = r.meta?.changes || 0;
    await this._updateNumSummary((sum) => { delete sum[svc]; }, ctx);
    return chg;
  }
  async getNumbersPage(svc, cKey, limit = 12, offset = 0) {
    const [rowsRes, cntRow] = await Promise.all([
      this.d1.prepare("SELECT id, number FROM numbers WHERE service = ? AND country_key = ? ORDER BY id ASC LIMIT ? OFFSET ?").bind(svc, cKey, limit, Math.max(0, offset)).all(),
      this.d1.prepare("SELECT COUNT(*) as cnt FROM numbers WHERE service = ? AND country_key = ?").bind(svc, cKey).first(),
    ]);
    return { rows: rowsRes?.results || [], total: Number(cntRow?.cnt || 0) };
  }
  async removeNumberById(id, svc = null, cKey = null, ctx = null) {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) return 0;
    let metaSvc = svc, metaCty = cKey;
    if (!metaSvc || !metaCty) {
      const row = await this.d1.prepare("SELECT service, country_key FROM numbers WHERE id = ?").bind(numId).first();
      if (!row) return 0;
      metaSvc = row.service; metaCty = row.country_key;
    }
    const r = await this.d1.prepare("DELETE FROM numbers WHERE id = ?").bind(numId).run();
    const chg = r.meta?.changes || 0;
    if (chg && metaSvc && metaCty) {
      await this._updateNumSummary((sum) => {
        if (sum?.[metaSvc]?.[metaCty] !== undefined) {
          const left = Number(sum[metaSvc][metaCty]) - chg;
          if (left > 0) sum[metaSvc][metaCty] = left;
          else delete sum[metaSvc][metaCty];
        }
      }, ctx);
    }
    return chg;
  }
  async removeNumbersByIds(ids, svc, cKey, ctx = null) {
    if (!ids?.length) return 0;
    const cleanIds = ids.map((x) => parseInt(x, 10)).filter((x) => !isNaN(x));
    if (!cleanIds.length) return 0;
    let deleted = 0;
    for (let i = 0; i < cleanIds.length; i += 80) {
      const ch = cleanIds.slice(i, i + 80);
      const r = await this.d1.prepare(`DELETE FROM numbers WHERE id IN (${ch.map(() => "?").join(",")})`).bind(...ch).run();
      deleted += Number(r?.meta?.changes || 0);
    }
    if (deleted > 0 && svc && cKey) {
      const remExact = await this.countCountryStock(svc, cKey, 101);
      await this._updateNumSummary((sum) => {
        if (remExact <= 0) { if (sum?.[svc]) delete sum[svc][cKey]; }
        else if (remExact < 101) { if (!sum[svc]) sum[svc] = {}; sum[svc][cKey] = remExact; }
        else if (sum?.[svc]?.[cKey] !== undefined) { sum[svc][cKey] = Math.max(101, Number(sum[svc][cKey]) - deleted); }
      }, ctx);
    }
    return deleted;
  }
  async removeNumbersByCleanList(cleanSet) {
    if (!cleanSet?.size) return 0;
    let rows = [];
    if (cleanSet.size <= 10) {
      const vals = [];
      for (const x of cleanSet) {
        const d = String(x || "").replace(/[^\d]/g, "");
        if (d) { vals.push(d, `+${d}`); }
      }
      const uniq = [...new Set(vals)].slice(0, 40);
      if (uniq.length) {
        const ph = uniq.map(() => "?").join(",");
        const res = await this.d1.prepare(`SELECT id, number, service, country_key FROM numbers WHERE number IN (${ph})`).bind(...uniq).all();
        rows = res?.results || [];
      }
    } else {
      const res = await this.d1.prepare("SELECT id, number, service, country_key FROM numbers").all();
      rows = res?.results || [];
    }
    const matchedRows = rows.filter((r) => cleanSet.has(String(r.number).replace(/[^\d]/g, "")));
    if (!matchedRows.length) return 0;
    const del = matchedRows.map((r) => r.id);
    for (let i = 0; i < del.length; i += 80) { const c = del.slice(i, i + 80); await this.d1.prepare(`DELETE FROM numbers WHERE id IN (${c.map(() => "?").join(",")})`).bind(...c).run(); }
    const touchedPairs = new Map();
    for (const r of matchedRows) touchedPairs.set(`${r.service}|${r.country_key}`, [r.service, r.country_key]);
    const pairCounts = await Promise.all([...touchedPairs.values()].map(async ([s, ck]) => [s, ck, await this.countCountryStock(s, ck, 101)]));
    await this._updateNumSummary((sum) => {
      for (const [s, ck, remExact] of pairCounts) {
        if (remExact <= 0) {
          if (sum?.[s]) delete sum[s][ck];
        } else if (remExact < 101) {
          if (!sum[s]) sum[s] = {};
          sum[s][ck] = remExact;
        } else if (sum?.[s]?.[ck] !== undefined) {
          sum[s][ck] = Math.max(101, Number(sum[s][ck]) - matchedRows.filter((r) => r.service === s && r.country_key === ck).length);
        }
      }
    });
    return del.length;
  }

  async addSold(item) {
    globalThis._activeLast4Cache = null;
    const clean = item.clean_number || String(item.number).replace(/[^\d]/g, "");
    await this.d1.prepare("INSERT INTO sold (number, clean_number, service, country, user_id, ts, expires_at, last_6, last_4, last_3) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(item.number, clean, item.service || "Facebook", item.country || "", String(item.user_id), item.ts, item.expires_at || null, clean.slice(-6), clean.slice(-4), clean.slice(-3)).run();
  }
  async addSoldBatch(items) {
    if (!items?.length) return;
    globalThis._activeLast4Cache = null;
    const stmt = this.d1.prepare("INSERT INTO sold (number, clean_number, service, country, user_id, ts, expires_at, last_6, last_4, last_3) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (let i = 0; i < items.length; i += 80) {
      await this.d1.batch(items.slice(i, i + 80).map((item) => {
        const clean = item.clean_number || String(item.number).replace(/[^\d]/g, "");
        return stmt.bind(item.number, clean, item.service || "Facebook", item.country || "", String(item.user_id), item.ts, item.expires_at || null, clean.slice(-6), clean.slice(-4), clean.slice(-3));
      }));
    }
  }
  async expireUserNumbers(uid) {
    globalThis._activeLast4Cache = null;
    const now = nowTs();
    await this.d1.prepare("UPDATE sold SET expires_at = ? WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)").bind(now - 1, String(uid), now).run();
  }
  async findActiveSoldByCandidates(cands, now, rawInput = "", includeExpired = false) {
    const expClause = includeExpired ? "1=1" : "(expires_at IS NULL OR expires_at > ?)";
    const expBind = includeExpired ? [] : [now];
    const rawStr = String(rawInput || "").trim();
    const hasMask = /[*xX#]/.test(rawStr);
    const cleans = [], l6 = [], l4 = [];
    let maskPrefix = "", maskSuffix = "";
    if (hasMask) {
      const m = rawStr.replace(/^\+/, "").match(/^(\d*)[^0-9]+(\d+)$/);
      if (m) {
        maskPrefix = m[1].replace(/[^\d]/g, "");
        maskSuffix = m[2].replace(/[^\d]/g, "");
      }
    }
    for (const c of cands || []) {
      const cl = String(c).replace(/[^\d]/g, "");
      if (cl.length >= 6) {
        cleans.push(cl);
        const nz = cl.replace(/^0+/, "");
        if (nz) cleans.push(nz);
        l6.push(cl.slice(-6));
      }
      if (cl.length >= 4) l4.push(cl.slice(-4));
    }
    const map = new Map();
    if (!hasMask && cleans.length) {
      const u = [...new Set(cleans)].slice(0, 30);
      const { results } = await this.d1.prepare(`SELECT * FROM sold WHERE ${expClause} AND clean_number IN (${u.map(() => "?").join(",")}) ORDER BY ts DESC`).bind(...expBind, ...u).all();
      for (const r of results || []) map.set(r.id, r);
      // Fallback ONLY for local-format numbers missing country dial prefix (require >=8 digits and valid dial-prefix boundary)
      if (!map.size && l6.length) {
        const u6 = [...new Set(l6)].slice(0, 20);
        const { results: r6 } = await this.d1.prepare(`SELECT * FROM sold WHERE ${expClause} AND last_6 IN (${u6.map(() => "?").join(",")}) ORDER BY ts DESC`).bind(...expBind, ...u6).all();
        for (const r of r6 || []) {
          const sc = String(r.clean_number || "");
          if (u.some((cand) => {
            if (sc === cand) return true;
            if (cand.length < 8 || sc.length < 8) return false;
            if (sc.endsWith(cand)) return Boolean(COUNTRY_MAP[sc.slice(0, sc.length - cand.length)]);
            if (cand.endsWith(sc)) return Boolean(COUNTRY_MAP[cand.slice(0, cand.length - sc.length)]);
            return false;
          })) {
            map.set(r.id, r);
          }
        }
      }
      return [...map.values()];
    }
    if (hasMask) {
      const sfx = maskSuffix || (l4[0] || "");
      // Require strong prefix+suffix coverage so masked numbers cannot collide on bare last-4 digits
      const validMask = (!maskPrefix && sfx.length >= 7) || (maskPrefix.length >= 2 && sfx.length >= 3 && (maskPrefix.length + sfx.length) >= 6);
      if (!validMask) return [];
      if (sfx.length >= 6) {
        const { results } = await this.d1.prepare(`SELECT * FROM sold WHERE ${expClause} AND last_6 = ? ORDER BY ts DESC`).bind(...expBind, sfx.slice(-6)).all();
        for (const r of results || []) {
          const sc = String(r.clean_number || "");
          if ((!maskPrefix || sc.startsWith(maskPrefix)) && sc.endsWith(sfx)) map.set(r.id, r);
        }
      }
      if (!map.size && sfx.length >= 4) {
        const { results } = await this.d1.prepare(`SELECT * FROM sold WHERE ${expClause} AND last_4 = ? ORDER BY ts DESC`).bind(...expBind, sfx.slice(-4)).all();
        for (const r of results || []) {
          const sc = String(r.clean_number || "");
          if ((!maskPrefix || sc.startsWith(maskPrefix)) && sc.endsWith(sfx)) map.set(r.id, r);
        }
      }
    }
    return [...map.values()];
  }
  cleanupExpiredSold() { globalThis._activeLast4Cache = null; const c = nowTs() - 86400; return this.d1.prepare("DELETE FROM sold WHERE expires_at IS NOT NULL AND expires_at < ? AND ts < ?").bind(c, c).run(); }

  addOtpEvent(ev) {
    return this.d1.prepare("INSERT INTO otp_events (ts, country, service, user_id, inbox, number, code, sms, digits, lang, duplicate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(ev.ts, ev.country || "", ev.service || "", ev.user_id ? String(ev.user_id) : null, ev.inbox ? 1 : 0, ev.number || "", ev.code || "", ev.sms || "", ev.digits || 0, ev.lang || "", ev.duplicate ? 1 : 0).run();
  }
  async getOtpEventsSince(sinceTs, limit = 1000) {
    const { results } = await this.d1.prepare("SELECT * FROM otp_events WHERE ts >= ? ORDER BY ts DESC LIMIT ?").bind(sinceTs, limit).all();
    return results || [];
  }
  async cleanupOldOtpEvents() {
    const cutoff = nowTs() - 7 * 86400;
    const agg = await this.d1.prepare("SELECT MAX(id) as max_id, SUM(CASE WHEN inbox = 1 THEN 1 ELSE 0 END) as sent_cnt, SUM(CASE WHEN inbox = 0 THEN 1 ELSE 0 END) as miss_cnt FROM otp_events WHERE ts < ?").bind(cutoff).first().catch(() => null);
    if (!agg?.max_id) return;
    const lockRes = await this.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)").bind(`otp_arch_${agg.max_id}`, nowTs()).run().catch(() => null);
    if ((lockRes?.meta?.changes || 0) === 1) {
      this._cache.delete("otp_lifetime_archived");
      this._cache.delete("otp_user_archived_map");
      const [cur, uArch, uRows] = await Promise.all([
        this.getKV("otp_lifetime_archived", { sent: 0, miss: 0, last_id: 0 }),
        this.getKV("otp_user_archived_map", {}),
        this.d1.prepare("SELECT user_id, COUNT(*) as cnt FROM otp_events WHERE id <= ? AND ts < ? AND inbox = 1 AND user_id IS NOT NULL AND user_id != 'No User' GROUP BY user_id").bind(agg.max_id, cutoff).all().catch(() => ({ results: [] })),
      ]);
      if (Number(agg.max_id) > Number(cur.last_id || 0)) {
        cur.sent = Number(cur.sent || 0) + Number(agg.sent_cnt || 0);
        cur.miss = Number(cur.miss || 0) + Number(agg.miss_cnt || 0);
        cur.last_id = Number(agg.max_id);
        await this.setKV("otp_lifetime_archived", cur);
        const nextMap = (uArch && typeof uArch === "object") ? { ...uArch } : {};
        let uDirty = false;
        for (const row of uRows?.results || []) {
          const uk = String(row.user_id || "").trim();
          const c = Number(row.cnt || 0);
          if (uk && c > 0) {
            nextMap[uk] = Number(nextMap[uk] || 0) + c;
            uDirty = true;
          }
        }
        if (uDirty) await this.setKV("otp_user_archived_map", nextMap);
      }
    }
    return this.d1.prepare("DELETE FROM otp_events WHERE id <= ? AND ts < ?").bind(agg.max_id, cutoff).run();
  }

  addWithdrawal(w) {
    const { id, user_id, method, amount, account, status, ts, type, ...extra } = w;
    return this.d1.prepare("INSERT INTO withdrawals (id, user_id, method, amount, account, status, ts, type, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(String(id), String(user_id), method || "", Number(amount || 0), account || "", status || "pending_manual", ts || 0, type || "manual", JSON.stringify(extra)).run();
  }
  async getWithdrawal(id) {
    const r = await this.d1.prepare("SELECT * FROM withdrawals WHERE id = ?").bind(String(id)).first();
    return r ? { ...JSON.parse(r.extra || "{}"), id: r.id, user_id: r.user_id, method: r.method, amount: r.amount, account: r.account, status: r.status, ts: r.ts, type: r.type } : null;
  }
  async updateWithdrawal(id, patch) {
    const cur = await this.getWithdrawal(id); if (!cur) return null;
    const u = { ...cur, ...patch };
    const { id: _i, user_id, method, amount, account, status, ts, type, ...extra } = u;
    await this.d1.prepare("UPDATE withdrawals SET method=?, amount=?, account=?, status=?, ts=?, type=?, extra=? WHERE id=?").bind(method || "", Number(amount || 0), account || "", status || "", ts || 0, type || "", JSON.stringify(extra), String(id)).run();
    return u;
  }
  async getWithdrawals(status = null, userId = null, limit = 50, offset = 0) {
    let sql = "SELECT * FROM withdrawals WHERE 1=1"; const b = [];
    if (status) { sql += " AND status = ?"; b.push(status); }
    if (userId) { sql += " AND user_id = ?"; b.push(String(userId)); }
    sql += " ORDER BY ts DESC LIMIT ? OFFSET ?"; b.push(limit, Math.max(0, Number(offset || 0)));
    const { results } = await this.d1.prepare(sql).bind(...b).all();
    return (results || []).map((r) => ({ ...JSON.parse(r.extra || "{}"), id: r.id, user_id: r.user_id, method: r.method, amount: r.amount, account: r.account, status: r.status, ts: r.ts, type: r.type }));
  }
  async countWithdrawals(status = null, userId = null) {
    let sql = "SELECT COUNT(*) as cnt FROM withdrawals WHERE 1=1"; const b = [];
    if (status) { sql += " AND status = ?"; b.push(status); }
    if (userId) { sql += " AND user_id = ?"; b.push(String(userId)); }
    const r = await this.d1.prepare(sql).bind(...b).first();
    return Number(r?.cnt || 0);
  }

  async isFilteredNumber(clean) { return !!(await this.d1.prepare("SELECT clean FROM filtered_numbers WHERE clean = ?").bind(clean).first()); }
  async getFilteredNumbersSet(cleanList = []) {
    const out = new Set();
    const uniq = [...new Set((cleanList || []).map((x) => String(x || "").trim()).filter(Boolean))];
    for (let i = 0; i < uniq.length; i += 80) {
      const ch = uniq.slice(i, i + 80);
      const res = await this.d1.prepare(`SELECT clean FROM filtered_numbers WHERE clean IN (${ch.map(() => "?").join(",")})`).bind(...ch).all();
      for (const r of res?.results || []) if (r.clean) out.add(String(r.clean));
    }
    return out;
  }
  addFilteredNumber(e) { return this.d1.prepare("INSERT INTO filtered_numbers (clean, number, ts, service, country, code) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(clean) DO UPDATE SET ts=excluded.ts, code=excluded.code").bind(e.clean, e.number || "", e.ts, e.service || "", e.country || "", e.code || "").run(); }
  async countFilteredNumbers() { const r = await this.d1.prepare("SELECT COUNT(*) as cnt FROM filtered_numbers").first(); return r ? r.cnt : 0; }
  clearFilteredNumbers() { return this.d1.prepare("DELETE FROM filtered_numbers").run(); }
  cleanupFilteredNumbers(hrs) { return hrs > 0 ? this.d1.prepare("DELETE FROM filtered_numbers WHERE ts < ?").bind(nowTs() - hrs * 3600).run() : Promise.resolve(); }

  async isApiMsgSeen(key) { return !!(await this.d1.prepare("SELECT msg_key FROM seen_api_msgs WHERE msg_key = ?").bind(key).first()); }
  markApiMsgSeen(key) { return this.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)").bind(key, nowTs()).run(); }
  async getSeenApiKeysSet(keys) {
    if (!keys?.length) return new Set();
    if (!globalThis._seenApiMem) globalThis._seenApiMem = new Set();
    const seen = new Set(), missing = [];
    for (const k of keys) {
      if (globalThis._seenApiMem.has(k)) seen.add(k);
      else missing.push(k);
    }
    if (missing.length) {
      const queries = [];
      for (let i = 0; i < missing.length; i += 90) {
        const ch = missing.slice(i, i + 90);
        queries.push(this.d1.prepare(`SELECT msg_key FROM seen_api_msgs WHERE msg_key IN (${ch.map(() => "?").join(",")})`).bind(...ch).all());
      }
      const resList = await Promise.all(queries);
      for (const r of resList) {
        for (const row of r?.results || []) {
          seen.add(row.msg_key);
          globalThis._seenApiMem.add(row.msg_key);
        }
      }
    }
    if (globalThis._seenApiMem.size > 5000) globalThis._seenApiMem = new Set([...globalThis._seenApiMem].slice(-2500));
    return seen;
  }
  async markApiMsgSeenBatch(keys) {
    if (!keys?.length) return;
    if (!globalThis._seenApiMem) globalThis._seenApiMem = new Set();
    const ts = nowTs(), stmt = this.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)");
    const batches = [];
    for (let i = 0; i < keys.length; i += 90) {
      const ch = keys.slice(i, i + 90);
      for (const k of ch) globalThis._seenApiMem.add(k);
      batches.push(this.d1.batch(ch.map((k) => stmt.bind(k, ts))));
    }
    await Promise.all(batches);
  }
  async getActiveSoldLast4Set(now, bypassCache = false) {
    const nowMs = Date.now(), cached = globalThis._activeLast4Cache;
    if (!bypassCache && cached && (nowMs - cached.ts < 2000)) return cached.set;
    const { results } = await this.d1.prepare("SELECT last_4 FROM sold WHERE expires_at > ?").bind(now).all();
    const out = new Set();
    for (const r of results || []) if (r.last_4) out.add(String(r.last_4));
    globalThis._activeLast4Cache = { ts: nowMs, set: out };
    return out;
  }
  cleanupSeenApiMsgs() { return this.d1.prepare("DELETE FROM seen_api_msgs WHERE ts < ?").bind(nowTs() - 86400).run(); }

  setSupportMap(msgId, uid) { return this.d1.prepare("INSERT INTO support_map (msg_id, user_id, ts) VALUES (?, ?, ?) ON CONFLICT(msg_id) DO UPDATE SET user_id=excluded.user_id, ts=excluded.ts").bind(String(msgId), String(uid), nowTs()).run(); }
  async getSupportMap(msgId) { const r = await this.d1.prepare("SELECT user_id FROM support_map WHERE msg_id = ?").bind(String(msgId)).first(); return r ? r.user_id : null; }
  _sumUserLbOtps(lb, uidStr) {
    let total = 0;
    for (const dMap of Object.values(lb?.daily_stats || {})) {
      total += Number(dMap?.[uidStr] || 0);
    }
    return total;
  }
  async getUserTotalOtps(uid) {
    const sUid = String(uid);
    const [r, uArch, lb] = await Promise.all([
      this.d1.prepare("SELECT COUNT(*) as cnt FROM otp_events WHERE user_id = ? AND inbox = 1").bind(sUid).first(),
      this.getKV("otp_user_archived_map", {}),
      this.getLeaderboard(),
    ]);
    const archPlusLive = Number(uArch?.[sUid] || 0) + Number(r?.cnt || 0);
    return Math.max(archPlusLive, this._sumUserLbOtps(lb, sUid));
  }
  async getUserProfileStats(uid) {
    const sUid = String(uid), now = nowTs();
    const [soldRow, otpRow, wdRow, uArch, lb] = await Promise.all([
      this.d1.prepare("SELECT COUNT(*) as cnt FROM sold WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)").bind(sUid, now).first(),
      this.d1.prepare("SELECT COUNT(*) as cnt FROM otp_events WHERE user_id = ? AND inbox = 1").bind(sUid).first(),
      this.d1.prepare("SELECT COUNT(*) as cnt, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as paid_cnt, COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END), 0) as paid, COALESCE(SUM(CASE WHEN status != 'rejected' THEN amount ELSE 0 END), 0) as withdrawn_or_pending FROM withdrawals WHERE user_id = ?").bind(sUid).first(),
      this.getKV("otp_user_archived_map", {}),
      this.getLeaderboard(),
    ]);
    const archPlusLive = Number(uArch?.[sUid] || 0) + Number(otpRow?.cnt || 0);
    return {
      activeNumbers: Number(soldRow?.cnt || 0),
      totalOtps: Math.max(archPlusLive, this._sumUserLbOtps(lb, sUid)),
      totalWithdrawals: Number(wdRow?.cnt || 0),
      paidWithdrawals: Number(wdRow?.paid_cnt || 0),
      totalPaid: Number(wdRow?.paid || 0),
      totalWithdrawnOrPending: Number(wdRow?.withdrawn_or_pending || 0),
    };
  }
}

// ============ 5. KEYBOARDS ============
function mainMenuKb(isAdmin = false, showClaimBonus = true, appOrigin = "", uid = "") {
  const raw = (typeof appOrigin === "string" && /^https:\/\//i.test(appOrigin)) ? appOrigin : (globalThis._appOrigin || "https://number-bot-10.pages.dev");
  const origin = raw.replace(/\/+$/, "");
  const uq = uid ? `?uid=${encodeURIComponent(String(uid))}&v=6` : "?v=6";
  const row2 = [{ text: "💰 My Wallet", style: "success" }];
  if (showClaimBonus) row2.push({ text: "💎 Claim Bonus", style: "primary" });
  const rows = [
    [
      { text: "📞 Get Number", style: "success" },
      { text: "📊 Live Traffic", web_app: { url: `${origin}/traffic-app${uq}` }, style: "success" },
    ],
    row2,
    [
      { text: "🏆 Leaderboard", web_app: { url: `${origin}/leaderboard-app${uq}` }, style: "primary" },
      { text: "👤 Profile Status", style: "primary" },
    ],
    [
      { text: "🎬 Method", style: "primary" },
      { text: "💬 Support", style: "danger" },
    ],
    ...(isAdmin ? [[{ text: "👑 Admin Panel", style: "primary" }]] : []),
  ];
  return rkb(rows);
}
function servicesKbAvailable(summary, walletConfig, platforms) {
  const buttons = [];
  for (const [svc, cmap] of Object.entries(summary || {})) {
    let total = 0;
    for (const [c, cnt] of Object.entries(cmap || {})) if (!isServiceCountryHidden(walletConfig, svc, c)) total += cnt;
    if (total > 0) {
      const [bText, bOpts] = serviceBtnProps(svc, platforms, { callback_data: `svc|${svc}`, style: "primary" });
      buttons.push(btn(bText, bOpts));
    }
  }
  const rows = [];
  if (buttons.length) { for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2)); }
  else rows.push([btn("🚫 No Numbers Available", { callback_data: "noop", icon_custom_emoji_id: CUSTOM_EMOJIS.trash, style: "danger" })]);
  if (walletConfig?.bulk_system_enabled !== false) rows.push([btn("🟢 Bulk Number", { callback_data: "bulk_menu", style: "success" })]);
  return ikb(rows);
}
function countriesKb(svc, cmap, walletConfig) {
  const buttons = [];
  for (const c of Object.keys(cmap || {}).sort()) {
    if (isServiceCountryHidden(walletConfig, svc, c) || !(cmap[c] > 0)) continue;
    const flagEid = resolveCountryFlagEid(c, walletConfig);
    buttons.push(btn(getCountryButtonLabel(c), { callback_data: `cty|${svc}|${c}`, ...(flagEid ? { icon_custom_emoji_id: flagEid } : {}), style: "primary" }));
  }
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back, style: "danger" })]);
  return ikb(rows);
}
function walletViewKb(walletConfig, user = null) {
  const dualOn = isDualCurrencyEnabled(walletConfig);
  const wdOn = walletConfig?.withdraw_enabled !== false;
  const cur = getUserCurrency(user, walletConfig);
  const curLabel = cur === "USD" ? "💱 Currency: 🇺🇸 USD ($)" : "💱 Currency: 🇧🇩 BDT (৳)";
  const rows = [
    [btn(wdOn ? "💸 Withdraw" : "🔴 Withdraw (OFF)", { callback_data: "withdraw_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.withdraw, style: wdOn ? "success" : "danger" }), btn("⚙️ Set Wallet", { callback_data: "set_wallet_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.set_wallet, style: "primary" })],
    [btn("📜 Withdraw History", { callback_data: "my_wd_history|0|wallet", style: "primary" }), btn("👥 Referral", { callback_data: "referral_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.users, style: "primary" })],
  ];
  const utilRow = [];
  if (dualOn) utilRow.push(btn(curLabel, { callback_data: "toggle_currency|wallet", style: "primary" }));
  utilRow.push(btn("🔄 Refresh", { callback_data: "refresh_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.refresh, style: "primary" }));
  rows.push(utilRow);
  if (walletConfig?.withdraw_tutorial_url) rows.push([btn("📺 Withdraw Tutorial", { url: walletConfig.withdraw_tutorial_url, style: "primary" })]);
  return ikb(rows);
}
function formatWdStatusIcon(status) {
  if (status === "completed") return "✅";
  if (status === "rejected") return "❌";
  return "⏳";
}
function formatWdStatusBadge(status) {
  if (status === "completed") return "✅ Approved";
  if (status === "rejected") return "❌ Declined (Refunded)";
  return "⏳ Pending";
}
function formatWdTimeBd(ts) {
  const n = Number(ts || 0);
  if (!n) return "N/A";
  const d = new Date((n + 6 * 3600) * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const hh = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ap = hh >= 12 ? "PM" : "AM";
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}, ${hh % 12 || 12}:${mm} ${ap} BD`;
}
function getWithdrawNotifyRecipients(env, walletConfig) {
  const out = new Set();
  if (env?.ADMIN_ID) out.add(String(env.ADMIN_ID).trim());
  for (const [sid, info] of Object.entries(walletConfig?.sub_admins || {})) {
    const perms = Array.isArray(info?.permissions) ? info.permissions : (Array.isArray(info?.perms) ? info.perms : []);
    if (perms.includes("all") || perms.includes("withdraw") || perms.includes("wallet")) out.add(String(sid).trim());
  }
  return [...out].filter(Boolean);
}
function formatUserWalletsText(user, walletConfig) {
  const entries = Object.entries(walletConfig?.withdraw_methods || {}).map(([m, d]) => {
    const num = String(user?.wallets?.[m] || "").trim();
    return `• <b>${escapeHtml(m)}:</b> ${num ? `<code>${escapeHtml(num)}</code> ✅` : "<i>Not Set</i>"}`;
  });
  for (const [m, val] of Object.entries(user?.wallets || {})) {
    if (!walletConfig?.withdraw_methods?.[m] && String(val || "").trim()) {
      entries.push(`• <b>${escapeHtml(m)}:</b> <code>${escapeHtml(String(val).trim())}</code> ✅`);
    }
  }
  return entries.length ? entries.join("\n") : "<i>No wallets saved</i>";
}
function resolveWdAccount(w, user) {
  const direct = String(w?.account || "").trim();
  if (direct) return direct;
  return String(user?.wallets?.[w?.method] || "").trim();
}
function encodeWdBackTag(filter, page, targetUid = null) {
  if (targetUid) return `u_${targetUid}_${page}`;
  const f = filter === "pending_manual" ? "p" : (filter === "completed" ? "c" : (filter === "rejected" ? "r" : "a"));
  return `${f}_${page}`;
}
function decodeWdBackCallback(tag = "") {
  const s = String(tag || "").trim();
  if (s.startsWith("u_")) {
    const parts = s.slice(2).split("_");
    const pg = parts.pop() || "0";
    return `adm_user_wd_hist|${parts.join("_")}|${pg}`;
  }
  const [f, pg] = s.split("_");
  const filter = f === "p" ? "pending_manual" : (f === "c" ? "completed" : (f === "r" ? "rejected" : "all"));
  return `adm_wd_history|${filter}|${pg || "0"}`;
}
function formatAdminWithdrawCard(w, wu, walletConfig) {
  const acc = resolveWdAccount(w, wu);
  const uName = wu?.name ? escapeHtml(wu.name) : `User ${w.user_id}`;
  const uTag = wu?.username ? ` (@${escapeHtml(wu.username)})` : "";
  const stBadge = formatWdStatusBadge(w.status);
  return (
    `💳 <b>Withdraw Request</b> <code>${escapeHtml(w.id)}</code>\n` +
    `📌 <b>Status:</b> ${stBadge}\n` +
    `👤 <b>User:</b> ${uName}${uTag} • <code>${escapeHtml(w.user_id)}</code>\n` +
    `🏦 <b>Method:</b> ${escapeHtml(w.method || "N/A")}\n` +
    `📱 <b>Wallet Number:</b> ${acc ? `<code>${escapeHtml(acc)}</code>` : "<i>Not Found</i>"}\n` +
    `💰 <b>Amount:</b> ${fmtDualCurrency(w.amount, w.currency || "BDT", walletConfig)}\n` +
    `⏰ <b>Time:</b> ${formatWdTimeBd(w.ts)}`
  );
}
function adminWithdrawCardKb(w, wu, isPending = false, backTag = "") {
  const acc = resolveWdAccount(w, wu);
  const rows = [];
  if (acc) rows.push([btn(`📋 Copy Number: ${acc.slice(0, 24)}`, { copy_text: acc, style: "primary" })]);
  if (isPending) {
    const tagSfx = backTag ? `|${backTag}` : "";
    rows.push([
      btn("✅ Approve", { callback_data: `wd_approve|${w.id}${tagSfx}`, style: "success" }),
      btn("❌ Decline (Refund)", { callback_data: `wd_reject|${w.id}${tagSfx}`, style: "danger" }),
    ]);
  }
  rows.push([
    btn("👤 View User", { callback_data: `adm_view_user|${w.user_id}` }),
    btn(backTag ? "🔙 Back to List" : "📜 History", { callback_data: backTag ? decodeWdBackCallback(backTag) : "adm_wd_history|all|0", style: "primary" }),
  ]);
  return ikb(rows);
}
function resolveTelegramTargetFromLink(explicitChatId = "", url = "") {
  const explicit = String(explicitChatId || "").trim();
  if (explicit) return explicit;
  const u = String(url || "").trim();
  if (!u) return "";
  if (u.startsWith("@") && /^@[A-Za-z0-9_]{3,32}$/.test(u)) return u;
  const m = /^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(u);
  return (m && !/^(joinchat|addlist)$/i.test(m[1])) ? `@${m[1]}` : "";
}
function maskWithdrawAccount(acc) {
  const s = String(acc || "").trim();
  if (!s) return "N/A";
  if (s.length <= 4) return `${s[0]}•••`;
  if (s.length <= 7) return `${s.slice(0, 2)}•••${s.slice(-2)}`;
  return `${s.slice(0, 3)}•••••${s.slice(-3)}`;
}
function resolveWithdrawNewsChannel(walletConfig = {}) {
  const cfg = walletConfig?.channel_logs?.withdraw || {};
  if (cfg.manually_disabled === true) {
    return { enabled: false, target: "", url: String(cfg.channel_url || "").trim(), source: "disabled", cfg };
  }
  const expTarget = resolveTelegramTargetFromLink(cfg.chat_id, cfg.channel_url);
  if (expTarget) {
    return { enabled: cfg.enabled !== false, target: expTarget, url: String(cfg.channel_url || "").trim(), source: "custom", cfg };
  }
  const req = Array.isArray(walletConfig?.required_channels) ? walletConfig.required_channels : [];
  const chEntries = req.map((c) => parseChannelEntry(c)).filter((e) => e.kind !== "group" && resolveTelegramTargetFromLink(e.id, e.url));
  const normMain = getMainChannelUrl(walletConfig).toLowerCase().replace(/\/+$/, "");
  const picked = chEntries.find((e) => /news/i.test(`${e.id} ${e.url} ${CHANNEL_TITLE_CACHE[e.id] || ""}`))
    || chEntries.find((e) => normMain && e.url && e.url.toLowerCase().replace(/\/+$/, "") !== normMain)
    || chEntries[0]
    || null;
  if (picked) {
    const t = resolveTelegramTargetFromLink(picked.id, picked.url);
    return { enabled: true, target: t, url: picked.url || "", source: "auto", cfg };
  }
  const mainUrl = getMainChannelUrl(walletConfig);
  const mainTarget = resolveTelegramTargetFromLink("", mainUrl);
  if (mainTarget) {
    return { enabled: true, target: mainTarget, url: mainUrl, source: "auto", cfg };
  }
  return { enabled: false, target: "", url: "", source: "none", cfg };
}
function formatWithdrawNewsMessage(w, wu, walletConfig) {
  const st = String(w?.status || "pending_manual");
  const hdr = st === "completed"
    ? "✅ <b>WITHDRAW APPROVED / PAID</b>"
    : (st === "rejected" ? "❌ <b>WITHDRAW DECLINED</b>" : "💸 <b>NEW WITHDRAW NOTIFICATION</b>");
  const uName = wu?.name ? escapeHtml(wu.name) : "User";
  const maskedUid = maskWithdrawAccount(String(w?.user_id || ""));
  const maskedAcc = maskWithdrawAccount(resolveWdAccount(w, wu));
  const stBadge = formatWdStatusBadge(st);
  return (
    `<blockquote>${hdr}\n\n` +
    `🆔 <b>ID:</b> <code>#${escapeHtml(w?.id || "")}</code>\n` +
    `👤 <b>User:</b> ${uName} (<code>${escapeHtml(maskedUid)}</code>)\n` +
    `🏦 <b>Method:</b> ${wdMethodIcon(w?.method)} <b>${escapeHtml(w?.method || "N/A")}</b>\n` +
    `📱 <b>Wallet:</b> <code>${escapeHtml(maskedAcc)}</code>\n` +
    `💰 <b>Amount:</b> ${fmtDualCurrency(w?.amount || 0, w?.currency || "BDT", walletConfig)}\n` +
    `📌 <b>Status:</b> ${stBadge}\n` +
    `⏰ <b>Time:</b> ${formatWdTimeBd(w?.ts)}</blockquote>`
  );
}
function buildWithdrawNewsKeyboard(botUrl, mainChUrl = "", newsUrl = "") {
  const row = [];
  if (botUrl) row.push(btn("🤖 Open Bot", { url: botUrl, style: "success" }));
  const cleanMain = String(mainChUrl || "").trim();
  const cleanNews = String(newsUrl || "").trim();
  if (cleanMain && cleanMain.toLowerCase().replace(/\/+$/, "") !== cleanNews.toLowerCase().replace(/\/+$/, "")) {
    row.push(btn("📢 Main Channel", { url: cleanMain, style: "primary" }));
  }
  return row.length ? ikb([row]) : null;
}
async function syncWithdrawNewsChannelPost(db, tg, w, wu, walletConfig, isUpdate = false) {
  if (!w) return null;
  const info = resolveWithdrawNewsChannel(walletConfig);
  const wdTg = info.cfg?.bot_token ? new TelegramAPI(info.cfg.bot_token) : tg;
  const botUrl = await getBotUrl(tg);
  const mainChUrl = getMainChannelUrl(walletConfig);
  const msgTxt = formatWithdrawNewsMessage(w, wu, walletConfig);
  const kb = buildWithdrawNewsKeyboard(botUrl, mainChUrl, info.url);
  if (isUpdate) {
    if (!w.news_channel_chat_id || !w.news_channel_msg_id) return null;
    try {
      return await wdTg.safeEditMessage(w.news_channel_chat_id, w.news_channel_msg_id, msgTxt, kb);
    } catch {
      return null;
    }
  }
  if (!info.enabled || !info.target) return null;
  try {
    const res = await wdTg.sendMessage(info.target, msgTxt, { disable_web_page_preview: true, ...(kb ? { reply_markup: kb } : {}) });
    globalThis._lastWdNewsStatus = { ok: Boolean(res?.ok), target: info.target, err: res?.ok ? "" : String(res?.description || "Telegram rejected message"), ts: nowTs() };
    if (res?.ok && res.result?.message_id && db && w.id) {
      await db.updateWithdrawal(w.id, { news_channel_chat_id: info.target, news_channel_msg_id: res.result.message_id }).catch(() => {});
    }
    return res;
  } catch (e) {
    globalThis._lastWdNewsStatus = { ok: false, target: info.target, err: String(e?.message || e || "Send error"), ts: nowTs() };
    return null;
  }
}
function buildWithdrawNewsSettingsView(walletConfig) {
  const info = resolveWithdrawNewsChannel(walletConfig);
  const cfg = info.cfg || {};
  const hasCustom = Boolean(String(cfg.chat_id || "").trim() || String(cfg.channel_url || "").trim());
  const isOn = info.enabled && Boolean(info.target);
  const srcTxt = info.source === "custom" ? "Custom Setup ✅" : (info.source === "auto" ? "Auto-Detected (Required/Main Channel) ⚡" : (info.source === "disabled" ? "Manually Turned OFF" : "Not Configured"));
  const lastSt = globalThis._lastWdNewsStatus;
  const stLine = lastSt ? `\n• <b>Last Post:</b> ${lastSt.ok ? `✅ OK (<code>${escapeHtml(lastSt.target)}</code>)` : `❌ Failed: <code>${escapeHtml(lastSt.err)}</code>`}` : "";
  const req = Array.isArray(walletConfig?.required_channels) ? walletConfig.required_channels : [];
  const chEntries = req.map((c, idx) => ({ e: parseChannelEntry(c), idx })).filter(({ e }) => e.kind !== "group" && resolveTelegramTargetFromLink(e.id, e.url));
  const rows = [
    [btn(info.enabled ? "📢 News Notify: ON ✅" : "📢 News Notify: OFF ❌", { callback_data: "adm_toggle_wd_news", style: info.enabled ? "success" : "danger" })],
    [btn("🔗 Set Channel Link", { callback_data: "adm_set_wd_news_url", style: "success" }), btn("💬 Set Channel Chat ID", { callback_data: "adm_set_wd_news_id", style: "primary" })],
  ];
  for (const { e, idx } of chEntries) {
    const t = resolveTelegramTargetFromLink(e.id, e.url);
    if (t && t !== cfg.chat_id) {
      rows.push([btn(`📌 Use Force-Join Channel: ${e.id}`, { callback_data: `adm_pick_wd_news|${idx}`, style: "primary" })]);
    }
  }
  if (info.target) rows.push([btn("🧪 Send Test Notification", { callback_data: "adm_wd_news_test", style: "primary" })]);
  if (hasCustom) rows.push([btn("🗑️ Clear Custom Channel", { callback_data: "adm_clear_wd_news", style: "danger" })]);
  rows.push([btn("🔙 Back", { callback_data: "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = (
    `📢 <b>Withdraw News Channel Setup</b>\n\n` +
    `• <b>Status:</b> ${isOn ? "🟢 ON (উইথড্র করলেই নিউজ চ্যানেলে পোস্ট যাবে)" : "🔴 OFF"}\n` +
    `• <b>Source:</b> ${srcTxt}\n` +
    `• <b>Target Channel ID:</b> ${info.target ? `<code>${escapeHtml(info.target)}</code>` : "<i>Not Set</i>"}\n` +
    `• <b>Channel Link:</b> ${info.url ? `<code>${escapeHtml(info.url)}</code>` : "<i>Not Set</i>"}${stLine}\n\n` +
    `💡 <i>টিপস: আপনার নিউজ চ্যানেলে বটকে <b>Admin</b> বানিয়ে চ্যানেলের ভেতর <code>/setnewschannel</code> লিখলেও সরাসরি কানেক্ট হয়ে যাবে! (প্রাইভেসি রক্ষায় ওয়ালেট নাম্বারের মাঝের অংশ হাইড থাকবে ও অ্যাপ্রুভ/ডিক্লাইন করলে মেসেজ অটো আপডেট হবে)</i>`
  );
  return [text, ikb(rows)];
}
async function buildAdminWithdrawHistoryView(db, walletConfig, filter = "all", page = 0, targetUid = null) {
  const validFilter = ["all", "pending_manual", "completed", "rejected"].includes(filter) ? filter : "all";
  const dbStatus = validFilter === "all" ? null : validFilter;
  const perPage = 8;
  const total = await db.countWithdrawals(dbStatus, targetUid);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const curPage = Math.max(0, Math.min(page, totalPages - 1));
  const list = await db.getWithdrawals(dbStatus, targetUid, perPage, curPage * perPage);
  const uMap = await db.getUsersBatch([...new Set(list.map((w) => String(w.user_id || "")).filter(Boolean))]);
  const backTag = encodeWdBackTag(validFilter, curPage, targetUid);
  const rows = [];
  if (!targetUid) {
    rows.push([
      btn(validFilter === "all" ? "📜 All ✓" : "📜 All", { callback_data: "adm_wd_history|all|0", style: validFilter === "all" ? "success" : "primary" }),
      btn(validFilter === "pending_manual" ? "⏳ Pending ✓" : "⏳ Pending", { callback_data: "adm_wd_history|pending_manual|0", style: validFilter === "pending_manual" ? "success" : "primary" }),
    ]);
    rows.push([
      btn(validFilter === "completed" ? "✅ Approved ✓" : "✅ Approved", { callback_data: "adm_wd_history|completed|0", style: validFilter === "completed" ? "success" : "primary" }),
      btn(validFilter === "rejected" ? "❌ Declined ✓" : "❌ Declined", { callback_data: "adm_wd_history|rejected|0", style: validFilter === "rejected" ? "success" : "primary" }),
    ]);
  }
  for (const w of list) {
    const wu = uMap.get(String(w.user_id || "")) || null;
    const acc = resolveWdAccount(w, wu) || "N/A";
    const uLbl = (wu?.name || String(w.user_id || "User")).slice(0, 14);
    const amtTxt = `৳${Number(w.amount || 0).toFixed(0)}`;
    const rowLabel = `${formatWdStatusIcon(w.status)} ${uLbl} • ${amtTxt} • ${w.method} (${acc.slice(0, 14)})`;
    rows.push([btn(rowLabel, { callback_data: `adm_wd_detail|${w.id}|${backTag}`, style: w.status === "pending_manual" ? "success" : "primary" })]);
  }
  const cbBase = targetUid ? `adm_user_wd_hist|${targetUid}` : `adm_wd_history|${validFilter}`;
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `${cbBase}|${curPage - 1}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `${cbBase}|${curPage + 1}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  rows.push([
    btn("🔄 Refresh", { callback_data: `${cbBase}|${curPage}`, style: "primary" }),
    btn("🔙 Back", { callback_data: targetUid ? `adm_view_user|${targetUid}` : "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
  ]);
  const scopeTitle = targetUid ? `📜 <b>User Withdraw History</b> (<code>${escapeHtml(targetUid)}</code>)` : `📜 <b>Withdraw History</b> (${validFilter === "all" ? "All" : formatWdStatusBadge(validFilter)})`;
  const hint = list.length
    ? `Page ${curPage + 1}/${totalPages} • Total: <b>${total}</b>\n\n<i>যেকোনো রো-তে ক্লিক করলে ওয়ালেট নাম্বার, বিস্তারিত ও Approve/Decline অপশন ওপেন হবে:</i>`
    : "<i>কোনো উইথড্র হিস্টোরি পাওয়া যায়নি।</i>";
  return { text: `${scopeTitle}\n${hint}`, kb: ikb(rows) };
}
async function buildUserWithdrawHistoryView(db, walletConfig, uid, page = 0, src = "wallet") {
  const u = await db.getUser(uid);
  const cur = getUserCurrency(u, walletConfig);
  const perPage = 8;
  const total = await db.countWithdrawals(null, uid);
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const curPage = Math.max(0, Math.min(page, totalPages - 1));
  const list = await db.getWithdrawals(null, uid, perPage, curPage * perPage);
  const rows = list.map((w) => {
    const acc = resolveWdAccount(w, u) || "N/A";
    const rowTxt = `${formatWdStatusIcon(w.status)} ${fmtCurrency(w.amount, cur, walletConfig)} • ${w.method} (${acc.slice(0, 14)})`;
    return [btn(rowTxt, { callback_data: `my_wd_detail|${w.id}|${src}|${curPage}`, style: w.status === "completed" ? "success" : (w.status === "rejected" ? "danger" : "primary") })];
  });
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `my_wd_history|${curPage - 1}|${src}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `my_wd_history|${curPage + 1}|${src}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  rows.push([
    btn("💸 Withdraw", { callback_data: "withdraw_menu", style: "success" }),
    btn("🔙 Back", { callback_data: src === "profile" ? "profile_back" : "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
  ]);
  const text = `📜 <b>My Withdraw History (${total})</b>\n\n${list.length ? `Page ${curPage + 1}/${totalPages} • <i>যেকোনো রো-তে ক্লিক করে বিস্তারিত দেখুন:</i>` : "<i>আপনি এখনো কোনো উইথড্র করেননি।</i>"}`;
  return { text, kb: ikb(rows) };
}
async function buildRemoveNumbersHomeView(db, platforms, statusNote = "") {
  const sum = await db.getAllNumbersSummary();
  const activeSvcs = [];
  let grandTotal = 0;
  for (const s of Object.keys(sum || {}).sort()) {
    const cnt = Object.values(sum[s] || {}).reduce((a, b) => a + Number(b || 0), 0);
    if (cnt > 0) { activeSvcs.push([s, cnt]); grandTotal += cnt; }
  }
  const btns = activeSvcs.map(([s, cnt]) => {
    const [bText, bOpts] = serviceBtnProps(s, platforms, { callback_data: `adm_rem_svc|${s}|0|0`, style: "primary" }, ` (${cnt})`);
    return btn(bText, bOpts);
  });
  const rows = [];
  for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
  if (grandTotal > 0) {
    rows.push([btn(`🧹 Clear ALL Services (${grandTotal})`, { callback_data: "adm_allremove", style: "danger" })]);
  }
  rows.push([btn("🔙 Back", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = (
    `${statusNote ? `${statusNote}\n\n` : ""}🗑️ <b>Remove Numbers — Select Service</b>\n\n` +
    `📦 <b>Total Stock:</b> <b>${grandTotal}</b> numbers\n\n` +
    `${activeSvcs.length ? "<i>যেকোনো সার্ভিসে ট্যাপ করুন; প্রতিটি ডিলিটের আগে কনফার্মেশন চাইবে:</i>" : "<i>স্টকে কোনো নাম্বার নেই।</i>"}`
  );
  return { text, kb: ikb(rows) };
}
function getBaseCountryGroupInfo(cKey) {
  const [rawBase] = splitCountryProvider(cKey);
  const baseTrim = String(rawBase || "").trim();
  const iso = resolveCountryIso(cKey);
  let gid = baseTrim.toLowerCase();
  let gLabel = getCountryButtonLabel(baseTrim);
  let gEid = resolveCountryFlagEid(baseTrim);
  if (iso) {
    const rawLow = baseTrim.replace(/[_-]+/g, " ").toLowerCase();
    let bestDial = /^\d+$/.test(baseTrim) && DIAL_TO_ISO[baseTrim] ? baseTrim : "";
    if (!bestDial) {
      for (const [d, codeIso] of Object.entries(DIAL_TO_ISO)) {
        if (codeIso.toLowerCase() !== iso) continue;
        const mn = (COUNTRY_MAP[d] || "").replace(/[^\x00-\x7F]/g, "").split("/")[0].trim().toLowerCase();
        if (mn && (rawLow.startsWith(mn) || rawLow.includes(mn))) { bestDial = d; break; }
        if (!bestDial) bestDial = d;
      }
    }
    gid = `iso:${iso}`;
    const dispKey = bestDial || baseTrim;
    gLabel = getCountryButtonLabel(dispKey);
    gEid = resolveCountryFlagEid(dispKey);
  }
  return { gid, gLabel, gEid };
}
function getServiceCountryGroups(cmap = {}) {
  const gMap = new Map();
  for (const [cKey, cntRaw] of Object.entries(cmap || {})) {
    const cnt = Number(cntRaw || 0);
    if (cnt <= 0) continue;
    const { gid, gLabel, gEid } = getBaseCountryGroupInfo(cKey);
    let grp = gMap.get(gid);
    if (!grp) {
      grp = { gid, label: gLabel, eid: gEid, total: 0, items: [] };
      gMap.set(gid, grp);
    }
    grp.total += cnt;
    grp.items.push([cKey, cnt]);
  }
  const groups = [...gMap.values()].sort((a, b) => a.label.localeCompare(b.label));
  for (const g of groups) g.items.sort((a, b) => a[0].localeCompare(b[0]));
  return groups;
}
async function buildRemoveServiceCountriesView(db, svc, platforms, mode = 0, page = 0, statusNote = "") {
  const cmap = await db.getCountryCounts(svc);
  const groups = getServiceCountryGroups(cmap);
  if (!groups.length) {
    return buildRemoveNumbersHomeView(db, platforms, statusNote || `ℹ️ <b>${escapeHtml(svc)}</b>-এ আর কোনো নাম্বার বাকি নেই।`);
  }
  const totalInSvc = groups.reduce((a, g) => a + g.total, 0);
  const perPage = 16;
  const totalPages = Math.max(1, Math.ceil(groups.length / perPage));
  const curPage = Math.max(0, Math.min(Number(page || 0), totalPages - 1));
  const slice = groups.slice(curPage * perPage, (curPage + 1) * perPage);
  const isOpenExtras = Number(mode) === 1;
  const rows = [
    [btn(`🔥 Delete ALL ${svc} (${totalInSvc})`, { callback_data: `adm_rem_sall|${svc}`, style: "danger" })],
    [
      btn(isOpenExtras ? "⚡ Delete Country" : "⚡ Delete Country ✓", { callback_data: `adm_rem_svc|${svc}|0|${curPage}`, style: isOpenExtras ? "primary" : "success" }),
      btn(isOpenExtras ? "📂 Open Extras ✓" : "📂 Open Extras", { callback_data: `adm_rem_svc|${svc}|1|${curPage}`, style: isOpenExtras ? "success" : "primary" }),
    ],
  ];
  const cBtns = slice.map((g, i) => {
    const gIdx = curPage * perPage + i;
    const exTag = g.items.length > 1 ? ` • ${g.items.length}` : "";
    return btn(`${g.label} (${g.total}${exTag})`, {
      callback_data: isOpenExtras ? `adm_rem_grp|${svc}|${gIdx}|0|0` : `adm_rem_gdel|${svc}|${gIdx}|${curPage}`,
      ...(g.eid ? { icon_custom_emoji_id: g.eid } : {}),
      style: isOpenExtras ? "primary" : "danger",
    });
  });
  for (let i = 0; i < cBtns.length; i += 2) rows.push(cBtns.slice(i, i + 2));
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `adm_rem_svc|${svc}|${isOpenExtras ? 1 : 0}|${curPage - 1}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `adm_rem_svc|${svc}|${isOpenExtras ? 1 : 0}|${curPage + 1}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  rows.push([btn("🔙 Services", { callback_data: "adm_remove", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const tip = isOpenExtras
    ? "<i>যেকোনো দেশে ট্যাপ করলে ওই দেশের ভেতরের সব Extra দেখাবে (এবং Extra ধরে বা ১টা ১টা নাম্বার কনফার্ম করে ডিলিট করতে পারবেন)।</i>"
    : "<i>যেকোনো দেশে ট্যাপ করলে ডিলিট কনফার্মেশন চাইবে — কনফার্ম করলে পুরো দেশ ডিলিট হয়ে এই পেজেই থাকবেন। (Extra ধরে ডিলিট করতে <b>📂 Open Extras</b> চাপুন)</i>";
  const text = `${statusNote ? `${statusNote}\n\n` : ""}🗑️ <b>Remove Numbers — ${escapeHtml(svc)}</b>\n📦 <b>Total:</b> <b>${totalInSvc}</b> numbers (${groups.length} countries)\n\n${tip}`;
  return { text, kb: ikb(rows) };
}
async function buildRemoveCountryExtrasView(db, svc, gIdx, platforms, subMode = 0, page = 0, statusNote = "") {
  const cmap = await db.getCountryCounts(svc);
  const groups = getServiceCountryGroups(cmap);
  const grp = groups[gIdx];
  if (!grp || !grp.items.length) {
    return buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, statusNote);
  }
  const perPage = 16;
  const totalPages = Math.max(1, Math.ceil(grp.items.length / perPage));
  const curPage = Math.max(0, Math.min(Number(page || 0), totalPages - 1));
  const slice = grp.items.slice(curPage * perPage, (curPage + 1) * perPage);
  const isNumMode = Number(subMode) === 1;
  const rows = [
    [btn(`🔥 Delete ALL ${grp.label} Extras (${grp.total})`, { callback_data: `adm_rem_gall|${svc}|${gIdx}`, ...(grp.eid ? { icon_custom_emoji_id: grp.eid } : {}), style: "danger" })],
    [
      btn(isNumMode ? "⚡ Delete Extra" : "⚡ Delete Extra ✓", { callback_data: `adm_rem_grp|${svc}|${gIdx}|0|${curPage}`, style: isNumMode ? "primary" : "success" }),
      btn(isNumMode ? "🔢 Pick 1-by-1 ✓" : "🔢 Pick 1-by-1", { callback_data: `adm_rem_grp|${svc}|${gIdx}|1|${curPage}`, style: isNumMode ? "success" : "primary" }),
    ],
  ];
  const eBtns = slice.map(([cKey, cnt], i) => {
    const eIdx = curPage * perPage + i;
    const flagEid = resolveCountryFlagEid(cKey);
    return btn(`${getCountryButtonLabel(cKey)} (${cnt})`, {
      callback_data: isNumMode ? `adm_rem_e1|${svc}|${gIdx}|${eIdx}|0` : `adm_rem_e0|${svc}|${gIdx}|${eIdx}|${curPage}`,
      ...(flagEid ? { icon_custom_emoji_id: flagEid } : {}),
      style: isNumMode ? "primary" : "danger",
    });
  });
  for (let i = 0; i < eBtns.length; i += 2) rows.push(eBtns.slice(i, i + 2));
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `adm_rem_grp|${svc}|${gIdx}|${isNumMode ? 1 : 0}|${curPage - 1}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `adm_rem_grp|${svc}|${gIdx}|${isNumMode ? 1 : 0}|${curPage + 1}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  rows.push([btn("🔙 Back to Countries", { callback_data: `adm_rem_svc|${svc}|1|0`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const tip = isNumMode
    ? "<i>যেকোনো Extra-তে ট্যাপ করলে ভেতরের নাম্বারগুলো দেখাবে — কনফার্ম করে ১টা ১টা নাম্বার ডিলিট করতে পারবেন।</i>"
    : "<i>যেকোনো Extra-তে ট্যাপ করলে ডিলিট কনফার্মেশন চাইবে — কনফার্ম করলে সেটি ডিলিট হয়ে এই পেজেই থাকবেন।</i>";
  const text = `${statusNote ? `${statusNote}\n\n` : ""}🗑️ <b>${escapeHtml(svc)} • ${escapeHtml(grp.label)}</b>\n📦 <b>Stock:</b> <b>${grp.total}</b> numbers (${grp.items.length} Extras)\n\n${tip}`;
  return { text, kb: ikb(rows) };
}
async function buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, page = 0, statusNote = "") {
  const perPage = 12;
  let curPage = Math.max(0, Number(page || 0));
  let res = await db.getNumbersPage(svc, cKey, perPage, curPage * perPage);
  if (res.total > 0 && !res.rows.length && curPage > 0) {
    curPage = Math.max(0, Math.ceil(res.total / perPage) - 1);
    res = await db.getNumbersPage(svc, cKey, perPage, curPage * perPage);
  }
  const totalPages = Math.max(1, Math.ceil(res.total / perPage));
  const nBtns = res.rows.map((r) => btn(`🗑️ ${r.number}`, { callback_data: `adm_rem_id|${r.id}|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "danger" }));
  const rows = [];
  for (let i = 0; i < nBtns.length; i += 2) rows.push(nBtns.slice(i, i + 2));
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `adm_rem_e1|${svc}|${gIdx}|${eIdx}|${curPage - 1}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `adm_rem_e1|${svc}|${gIdx}|${eIdx}|${curPage + 1}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  if (res.rows.length) {
    rows.push([
      btn(`🗑️ Delete Page (${res.rows.length})`, { callback_data: `adm_rem_pg|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "danger" }),
      btn(`🔥 Delete ALL (${res.total})`, { callback_data: `adm_rem_e0|${svc}|${gIdx}|${eIdx}|0`, style: "danger" }),
    ]);
  }
  rows.push([btn("🔙 Back to Extras", { callback_data: `adm_rem_grp|${svc}|${gIdx}|1|0`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = (
    `${statusNote ? `${statusNote}\n\n` : ""}🗑️ <b>${escapeHtml(svc)} • ${escapeHtml(getCountryButtonLabel(cKey))}</b>\n` +
    `📦 <b>Remaining:</b> <b>${res.total}</b> numbers (Page ${curPage + 1}/${totalPages})\n\n` +
    `${res.rows.length ? "<i>যেকোনো নাম্বারে ট্যাপ করলে ডিলিট কনফার্মেশন চাইবে — কনফার্ম করে ডিলিট করতে পারবেন:</i>" : "<i>এই Extra-তে আর কোনো নাম্বার নেই।</i>"}`
  );
  return { text, kb: ikb(rows), total: res.total };
}
function getMinWithdrawableInCurrency(minW, cur, rate) {
  const m = Math.max(0, Number(minW ?? 10));
  if (cur === "USD") return Math.ceil((m / Math.max(1, rate)) * 100 - 1e-9) / 100;
  return Math.ceil(m - 1e-9);
}
function getMaxWithdrawableInCurrency(balBdt, cur, rate) {
  const b = Math.max(0, Number(balBdt || 0));
  if (cur === "USD") return Math.floor((b / Math.max(1, rate)) * 100 + 1e-9) / 100;
  return Math.floor(b + 1e-9);
}
async function sendWithdrawAmountPrompt(tg, chatId, msgId, u, m, walletConfig, edit = false) {
  const cur = getUserCurrency(u, walletConfig), rate = getUsdRate(walletConfig);
  const balBdt = Number(u?.balance || 0);
  const minW = Number(walletConfig.withdraw_methods?.[m]?.min_withdraw ?? 10);
  const acc = String(u?.wallets?.[m] || "").trim();
  const minInCur = getMinWithdrawableInCurrency(minW, cur, rate);
  const maxInCur = getMaxWithdrawableInCurrency(balBdt, cur, rate);
  const minDisplay = cur === "USD" ? `$${minInCur.toFixed(2)}` : `৳${minInCur}`;
  const canWd = maxInCur >= minInCur && maxInCur > 0 && balBdt >= minW - 0.001;
  const presetsCur = cur === "USD"
    ? [minInCur, 1, 2, 5, 10, 20]
    : [...new Set([minInCur, 20, 40, 50, 60, 80, 100, 200, 500])].sort((a, b) => a - b);
  const quickBtns = [];
  const seenQ = new Set();
  for (const val of presetsCur) {
    const vStr = cur === "USD" ? val.toFixed(2) : String(Math.round(val));
    if (seenQ.has(vStr)) continue;
    if (canWd && val >= minInCur - 0.001 && val < maxInCur - 0.001) {
      seenQ.add(vStr);
      const lbl = cur === "USD" ? `⚡ $${vStr}` : `⚡ ৳${vStr}`;
      quickBtns.push(btn(lbl, { callback_data: `wd_quick|${m}|${vStr}`, style: "success" }));
    }
    if (quickBtns.length >= 7) break;
  }
  if (canWd) {
    const maxLbl = cur === "USD" ? `💸 All ($${maxInCur.toFixed(2)})` : `💸 All (৳${maxInCur})`;
    quickBtns.push(btn(maxLbl, { callback_data: `wd_quick|${m}|all`, style: "success" }));
  }
  const rows = [];
  for (let i = 0; i < quickBtns.length; i += 3) rows.push(quickBtns.slice(i, i + 3));
  if (canWd) rows.push([btn("✏️ Custom Amount লিখুন", { callback_data: `wd_custom|${m}`, style: "primary" })]);
  rows.push([btn(`✏️ Change ${m} Number`, { callback_data: `set_w|${m}|wd`, style: "primary" }), btn("🔙 Back", { callback_data: "withdraw_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const exAmt = cur === "USD" ? maxInCur.toFixed(2) : String(Math.min(maxInCur, minInCur + 2));
  const wdAvailLine = cur === "BDT" && (balBdt - maxInCur) > 0.009
    ? `\n✅ <b>Withdrawable (পয়েন্ট ছাড়া):</b> <b>৳${maxInCur}</b>`
    : "";
  const tip = canWd
    ? `নিচের বাটনে চাপুন, অথবা <b>✏️ Custom Amount</b>-এ চেপে / সরাসরি মেসেজে আপনার পছন্দের অ্যামাউন্ট লিখে পাঠান (যেমন: <code>${exAmt}</code>)${cur === "BDT" ? "। <i>(দশমিক/পয়েন্ট ছাড়া পূর্ণসংখ্যা)</i>" : "।"}`
    : `⚠️ উইথড্র করার জন্য আপনার ন্যূনতম <b>${minDisplay}</b>${cur === "BDT" ? " (পূর্ণসংখ্যা)" : ""} ব্যালেন্স থাকতে হবে।`;
  const txt = `💸 <b>Withdraw via ${escapeHtml(m)}</b>\n\n📱 <b>Wallet Number:</b> <code>${escapeHtml(acc)}</code>\n💰 <b>Your Balance:</b> ${fmtDualCurrency(balBdt, cur, walletConfig)}${wdAvailLine}\n📌 <b>Min Withdraw:</b> <b>${minDisplay}</b>\n\n${tip}`;
  if (edit && msgId) await tg.safeEditMessage(chatId, msgId, txt, ikb(rows));
  else await tg.sendMessage(chatId, txt, { reply_markup: ikb(rows) });
}
async function submitWithdrawalRequest(db, tg, env, chatId, uid, u, method, rawAmt, cur, walletConfig, editMsgId = null) {
  if (walletConfig.withdraw_enabled === false) {
    u.pending_action = null; await db.saveUser(uid, u);
    const errTxt = "🔴 <b>Withdraw System is currently OFF!</b>\n\nঅ্যাডমিন উইথড্র সাময়িকভাবে বন্ধ রেখেছেন।";
    if (editMsgId) await tg.safeEditMessage(chatId, editMsgId, errTxt, ikb([[btn("🔙 Wallet", { callback_data: "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
    else await tg.sendMessage(chatId, errTxt);
    return false;
  }
  const accNum = String(u.wallets?.[method] || "").trim();
  if (!accNum) {
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `⚠️ Set your <b>${escapeHtml(method)}</b> wallet number first!`, { reply_markup: ikb([[btn(`⚙️ Set ${method}`, { callback_data: `set_w|${method}|wd`, style: "primary" })]]) });
    return false;
  }
  const rate = getUsdRate(walletConfig);
  const minW = Number(walletConfig.withdraw_methods?.[method]?.min_withdraw ?? 10);
  const balBdt = Number(u.balance || 0);
  const minInCur = getMinWithdrawableInCurrency(minW, cur, rate);
  const maxInCur = getMaxWithdrawableInCurrency(balBdt, cur, rate);
  if (cur === "BDT" && !isNaN(rawAmt) && rawAmt > 0 && Math.abs(rawAmt - Math.round(rawAmt)) > 1e-6) {
    const sug = maxInCur >= minInCur ? maxInCur : minInCur;
    await tg.sendMessage(chatId, `⚠️ <b>পয়েন্ট (দশমিক) উইথড্র করা যাবে না!</b>\nঅনুগ্রহ করে দশমিক ছাড়া শুধু পূর্ণসংখ্যা লিখুন (যেমন: <code>${sug}</code>)।\n\n📌 <b>Min Withdraw:</b> <b>৳${minInCur}</b>\n✅ <b>Withdrawable Balance:</b> <b>৳${maxInCur}</b>`);
    return false;
  }
  const normalizedRaw = cur === "BDT" ? Math.round(rawAmt) : rawAmt;
  const bdtAmt = cur === "USD" ? Number((normalizedRaw * rate).toFixed(2)) : normalizedRaw;
  if (isNaN(normalizedRaw) || normalizedRaw <= 0 || bdtAmt < (minW - 0.001) || bdtAmt > (balBdt + 0.001)) {
    const errTxt = cur === "BDT"
      ? `❌ Invalid amount!\n📌 <b>Min:</b> <code>৳${minInCur}</code> • <b>Withdrawable:</b> <code>৳${maxInCur}</code>`
      : `❌ Invalid <b>${cur}</b> amount!\n📌 <b>Min:</b> <code>$${minInCur.toFixed(2)}</code> • <b>Withdrawable:</b> <code>$${maxInCur.toFixed(2)}</code>`;
    await tg.sendMessage(chatId, errTxt);
    return false;
  }
  const finalBdt = cur === "BDT" ? normalizedRaw : Math.min(balBdt, bdtAmt);
  u.balance = Math.max(0, Number((Number(u.balance || 0) - finalBdt).toFixed(4)));
  u.pending_action = null;
  await db.saveUser(uid, u);
  const wId = `W${nowTs()}${Math.floor(Math.random() * 900 + 100)}`;
  const wdObj = { id: wId, user_id: uid, method, amount: finalBdt, currency: cur, requested_amount: rawAmt, account: accNum, status: "pending_manual", ts: nowTs(), type: "manual" };
  await db.addWithdrawal(wdObj);
  const cardTxt = formatAdminWithdrawCard(wdObj, u, walletConfig);
  const cardKb = adminWithdrawCardKb(wdObj, u, true);
  const adminPromises = getWithdrawNotifyRecipients(env, walletConfig).map((admTarget) =>
    tg.sendMessage(admTarget, cardTxt, { reply_markup: cardKb }).catch(() => {})
  );
  await Promise.all([...adminPromises, syncWithdrawNewsChannelPost(db, tg, wdObj, u, walletConfig, false)]);
  const doneTxt = `✅ <b>Withdraw Request Submitted!</b>\n\n💳 <b>ID:</b> <code>${wId}</code>\n🏦 <b>Method:</b> ${escapeHtml(method)}\n📱 <b>Wallet:</b> <code>${escapeHtml(accNum)}</code>\n💰 <b>Amount:</b> ${fmtDualCurrency(finalBdt, cur, walletConfig)}\n📌 <b>Status:</b> ⏳ Pending Admin Approval`;
  const doneKb = ikb([[btn("📜 Withdraw History", { callback_data: "my_wd_history|0|wallet", style: "primary" }), btn("💰 Back to Wallet", { callback_data: "wallet_back", style: "success" })]]);
  if (editMsgId) await tg.safeEditMessage(chatId, editMsgId, doneTxt, doneKb);
  else await tg.sendMessage(chatId, doneTxt, { reply_markup: doneKb });
  return true;
}
function adminWalletMenuPayload(walletConfig, statusNote = "", pendingCount = null) {
  const usdRate = getUsdRate(walletConfig);
  const dualOn = isDualCurrencyEnabled(walletConfig);
  const wdOn = walletConfig?.withdraw_enabled !== false;
  const defCur = dualOn && String(walletConfig.default_currency || "BDT").toUpperCase() === "USD" ? "USD" : "BDT";
  const wSummary = Object.entries(walletConfig.withdraw_methods || {}).map(([m, d]) => `• <b>${escapeHtml(m)}:</b> ৳${Number(d.min_withdraw ?? 10).toFixed(2)}${dualOn ? ` (${fmtCurrency(d.min_withdraw ?? 10, "USD", walletConfig)})` : ""}`).join("\n");
  const pendLbl = pendingCount !== null ? `⏳ Pending (${pendingCount})` : "⏳ Pending Requests";
  const newsInfo = resolveWithdrawNewsChannel(walletConfig);
  const newsOn = newsInfo.enabled && Boolean(newsInfo.target);
  const text = `💰 <b>Wallet &amp; Withdraw</b>\n\n${statusNote ? `${statusNote}\n` : ""}💸 <b>Withdraw System:</b> <b>${wdOn ? "🟢 ON (Users can withdraw)" : "🔴 OFF (Disabled)"}</b>\n📢 <b>News Channel Notify:</b> <b>${newsOn ? `🟢 ON (${escapeHtml(newsInfo.target)})` : "🔴 OFF"}</b>\n💱 <b>Dual Currency (USD $):</b> <b>${dualOn ? "ON ✅ (BDT + USD)" : "OFF ❌ (BDT Only)"}</b>\n💵 <b>1 USD Rate:</b> <code>$1 USD = ৳${usdRate.toFixed(2)} BDT</code>\n🌐 <b>Default Currency:</b> <b>${defCur === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)"}</b>\n\n<b>💳 Current Minimum Withdraw:</b>\n${wSummary || "৳10.00"}`;
  const kb = ikb([
    [btn(wdOn ? "🟢 Withdraw System: ON" : "🔴 Withdraw System: OFF", { callback_data: "adm_toggle_withdraw", style: wdOn ? "success" : "danger" }), btn(newsOn ? "📢 News Notify: ON ✅" : "📢 News Notify: OFF", { callback_data: "adm_wd_news_menu", style: newsOn ? "success" : "primary" })],
    [btn(pendLbl, { callback_data: "adm_withdraw_requests", style: pendingCount > 0 ? "success" : "primary" }), btn("📜 Withdraw History", { callback_data: "adm_wd_history|all|0", style: "primary" })],
    [btn(`💱 Dual Currency: ${dualOn ? "ON ✅" : "OFF ❌"}`, { callback_data: "adm_toggle_dual_currency", style: dualOn ? "success" : "danger" }), btn(`🌐 Default: ${defCur}`, { callback_data: "adm_toggle_default_currency", style: "primary" })],
    [btn(`💵 $1 = ৳${usdRate.toFixed(2)}`, { callback_data: "adm_set_usd_rate", style: "primary" }), btn("💳 Min Withdraw", { callback_data: "adm_min_withdraw_menu", style: "primary" })],
    [btn("💵 Rate Settings", { callback_data: "adm_rate_settings" }), btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
  ]);
  return [text, kb];
}
function numbersMenuKb(walletConfig = {}) {
  const holdM = Math.round(getHoldSeconds(walletConfig) / 60);
  const snOn = walletConfig.stock_notify_enabled !== false;
  const numLimit = getCountryNumberLimit(walletConfig);
  return ikb([
    [btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" }), btn("➖ Remove Numbers", { callback_data: "adm_remove", style: "danger" })],
    [btn("🌐 Services (Add/Remove)", { callback_data: "adm_platforms_menu", style: "primary" }), btn("🌍 Manage Countries", { callback_data: "adm_countries_menu", style: "primary" })],
    [btn(`🔢 Numbers / Click: ${numLimit}`, { callback_data: "adm_num_limit_menu", style: "success" }), btn(`⏳ Hold Time: ${holdM}M`, { callback_data: "adm_set_hold_time", style: "primary" })],
    [btn("🎬 Method (Video/File/Text)", { callback_data: "adm_method_videos_menu", style: "primary" }), btn("👥 OTP Group Link", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.otp_group, style: "primary" })],
    [btn(`🔔 Stock Notify: ${snOn ? "ON ✅" : "OFF ❌"}`, { callback_data: "adm_toggle_stock_notify", style: snOn ? "success" : "danger" }), btn("🧹 Clear All Numbers", { callback_data: "adm_allremove", style: "danger" })],
    [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back, style: "danger" })],
  ]);
}
function adminPanelKb(uid, env, walletConfig) {
  const isSup = isSuperAdmin(uid, env), rows = [], m = [];
  if (isSup) rows.push([btn("👑 Manage Admins (Super Admin)", { callback_data: "adm_manage_admins_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.shield, style: "primary" })]);
  if (isSup || hasPermission(uid, "numbers", env, walletConfig) || hasPermission(uid, "filter", env, walletConfig)) {
    m.push(btn("📱 Numbers Management", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.mobile, style: "success" }));
    m.push(btn("🟢 Bulk Number Manage", { callback_data: "adm_bulk_settings_menu", style: "success" }));
  }
  if (isSup || hasPermission(uid, "stats", env, walletConfig) || isAdminUser(uid, env, walletConfig)) {
    m.push(btn("📊 Traffic & Stats", { callback_data: "adm_menu_stats", icon_custom_emoji_id: CUSTOM_EMOJIS.chart, style: "primary" }));
    m.push(btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.lb_trophy, style: "primary" }));
  }
  if (isSup || hasPermission(uid, "wallet", env, walletConfig) || hasPermission(uid, "withdraw", env, walletConfig)) {
    m.push(btn("💰 Wallet & Withdraw", { callback_data: "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.wallet, style: "success" }));
    m.push(btn("🎁 Reward Management", { callback_data: "adm_reward_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.dollar, style: "primary" }));
    m.push(btn("💎 Claim Bonus", { callback_data: "adm_bonus_menu", style: "primary" }));
  }
  if (isSup || hasPermission(uid, "platforms", env, walletConfig)) m.push(btn("🌐 Services (Add/Remove)", { callback_data: "adm_menu_platforms", icon_custom_emoji_id: CUSTOM_EMOJIS.folder, style: "primary" }));
  if (isSup || hasPermission(uid, "platforms", env, walletConfig) || hasPermission(uid, "numbers", env, walletConfig)) m.push(btn("🎬 Method", { callback_data: "adm_method_videos_menu", style: "primary" }));
  if (isSup || hasPermission(uid, "stats", env, walletConfig) || isAdminUser(uid, env, walletConfig)) m.push(btn("👥 User Management", { callback_data: "adm_menu_users", icon_custom_emoji_id: CUSTOM_EMOJIS.users, style: "primary" }));
  if (isSup || hasPermission(uid, "broadcast", env, walletConfig)) {
    m.push(btn("📢 Broadcast & Channels", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.broadcast, style: "primary" }));
    m.push(btn("🔒 Force Join Channels", { callback_data: "adm_channels_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.channel_settings, style: "primary" }));
  }
  if (isSup || hasPermission(uid, "otp_inbox", env, walletConfig)) m.push(btn("📥 OTP System & Inbox", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.otp_settings, style: "success" }));
  if (isSup || hasPermission(uid, "control", env, walletConfig)) m.push(btn("⚙️ System & Security", { callback_data: "adm_menu_system", icon_custom_emoji_id: CUSTOM_EMOJIS.shield, style: "primary" }));
  for (let i = 0; i < m.length; i += 2) rows.push(m.slice(i, i + 2));
  return ikb(rows);
}

// ============ 6. CORE SERVICES ============
function parseChannelEntry(ch) {
  if (ch && typeof ch === "object") {
    return {
      id: String(ch.id || "").trim(),
      url: String(ch.url || "").trim(),
      kind: ch.kind === "group" ? "group" : "channel",
    };
  }
  const s = String(ch || "").trim();
  if (s.includes("|")) {
    const [idPart, urlPart] = s.split("|", 2).map((x) => x.trim());
    return { id: idPart, url: urlPart, kind: "channel" };
  }
  if (/^https?:\/\/(?:t\.me|telegram\.me)\//i.test(s)) {
    const slug = s.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, "").split(/[/?#]/)[0];
    if (slug && !slug.startsWith("+") && !/^(joinchat|addlist)$/i.test(slug)) {
      return { id: `@${slug}`, url: `https://t.me/${slug}`, kind: "channel" };
    }
    return { id: "", url: s, kind: "channel" };
  }
  const clean = s.startsWith("@") ? s : (/^-?\d+$/.test(s) ? s : `@${s}`);
  const url = clean.startsWith("@") ? `https://t.me/${clean.slice(1)}` : "";
  return { id: clean, url, kind: "channel" };
}
function getMainChannelUrl(walletConfig = {}) {
  if (walletConfig?.main_channel_cleared) return "";
  const explicit = String(walletConfig?.main_channel_url || "").trim();
  if (explicit) {
    if (/^https?:\/\//i.test(explicit)) return explicit;
    return `https://t.me/${explicit.replace(/^@/, "")}`;
  }
  const req = Array.isArray(walletConfig?.required_channels) ? walletConfig.required_channels : [];
  for (const ch of req) {
    const entry = parseChannelEntry(ch);
    if (entry?.url && entry.kind !== "group" && !/ROXYSMSNEWS/i.test(entry.url) && !/ROXYSMSNEWS/i.test(entry.id || "")) return entry.url;
  }
  for (const ch of req) {
    const entry = parseChannelEntry(ch);
    if (entry?.url && !/ROXYSMSNEWS/i.test(entry.url) && !/ROXYSMSNEWS/i.test(entry.id || "")) return entry.url;
  }
  return "";
}
function getLiveSupportUsername(walletConfig = {}) {
  const raw = String(walletConfig?.support_username || "").trim();
  if (!raw) return "";
  const m = /^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(raw);
  const uname = m ? m[1] : raw.replace(/^@/, "");
  return /^[A-Za-z0-9_]{3,32}$/.test(uname) ? uname : "";
}
function getLiveSupportUrl(walletConfig = {}) {
  const uname = getLiveSupportUsername(walletConfig);
  return uname ? `https://t.me/${uname}` : "";
}
async function getChannelTitle(ch, tg) {
  const entry = parseChannelEntry(ch);
  const c = entry.id;
  if (CHANNEL_TITLE_CACHE[c]) return CHANNEL_TITLE_CACHE[c];
  try { const r = await tg.getChat(c); if (r.ok && r.result?.title) { CHANNEL_TITLE_CACHE[c] = r.result.title; return r.result.title; } } catch {}
  return c.replace(/^@/, "");
}
async function getUnjoinedChannels(userId, db, tg, env, walletConfig, force = false, ctx = null) {
  if (isAdminUser(userId, env, walletConfig)) return [];
  const req = walletConfig.required_channels !== undefined ? walletConfig.required_channels : DEFAULT_REQUIRED_CHANNELS;
  if (!req?.length) return [];
  const chUpdatedAt = Number(walletConfig.channels_updated_at || 0);
  const existingUser = await db.getUser(userId);
  if (existingUser?.joined && existingUser.joined >= chUpdatedAt) {
    if (!force || (nowTs() - Number(existingUser.joined)) < 120) return [];
  }
  const results = await Promise.all(req.map(async (ch) => {
    const entry = parseChannelEntry(ch);
    try {
      const r = await tg.getChatMember(entry.id, userId);
      return (!r.ok || !["member", "administrator", "creator"].includes(r.result?.status)) ? ch : null;
    } catch { return ch; }
  }));
  const unjoined = results.filter(Boolean);
  if (!unjoined.length && existingUser) {
    const now = nowTs();
    if (!existingUser.joined || existingUser.joined < chUpdatedAt || (now - Number(existingUser.joined)) >= 300) {
      existingUser.joined = now;
      const sp = db.saveUser(userId, existingUser);
      if (ctx?.waitUntil) ctx.waitUntil(sp); else await sp;
    }
  }
  return unjoined;
}
async function ensureMembership(uid, chatId, msgId, db, tg, env, walletConfig, ctx = null, force = false) {
  const unjoined = await getUnjoinedChannels(uid, db, tg, env, walletConfig, force, ctx);
  if (!unjoined.length) return true;
  const titleList = await Promise.all(unjoined.map((ch) => getChannelTitle(ch, tg)));
  const titles = [], rows = [];
  unjoined.forEach((ch, idx) => {
    const entry = parseChannelEntry(ch), title = titleList[idx];
    const icon = entry.kind === "group" ? "👥" : "📢";
    titles.push(`${icon} ${title}`);
    if (entry.url) rows.push([btn(`${icon} ${title}`, { url: entry.url, style: "primary" })]);
  });
  rows.push([btn("✅ I have joined", { callback_data: "check_join", icon_custom_emoji_id: CUSTOM_EMOJIS.check, style: "success" })]);
  const prompt = `🔒 <b>Access Restricted</b>\n\nবটটি ব্যবহার করতে আগে নিচের চ্যানেল ও গ্রুপে জয়েন করুন:\n${titles.join("\n")}\n\nজয়েন করার পর <b>✅ I have joined</b> বাটনে ক্লিক করুন।`;
  if (msgId) await tg.safeEditMessage(chatId, msgId, prompt, ikb(rows));
  else await tg.sendMessage(chatId, prompt, { reply_markup: ikb(rows) });
  return false;
}

function getMethodPosts(item = {}) {
  let posts = [];
  if (Array.isArray(item?.posts) && item.posts.length) posts = item.posts;
  else if (item && (item.file_id || item.text || item.url || (item.chat_id && item.message_id))) posts = [item];
  if (posts.length > 1 && !item?.manual_order) {
    const firstChat = String(posts[0]?.chat_id || "");
    const allSameChatMid = firstChat && posts.every((p) => String(p?.chat_id || "") === firstChat && Number(p?.message_id || 0) > 0);
    if (allSameChatMid) {
      return [...posts].sort((a, b) => Number(a.message_id || 0) - Number(b.message_id || 0));
    }
  }
  return posts;
}
function methodItemIcon(item = {}) {
  const posts = getMethodPosts(item);
  if (posts.length > 1) return "📂";
  const first = posts[0] || item;
  if (first.url && /^https?:\/\//i.test(String(first.url))) return "🔗";
  if (first.type === "voice") return "🎤";
  if (first.type === "audio") return "🎵";
  if (first.type === "video_note") return "⭕";
  if (first.type === "sticker") return "✨";
  if (first.type === "document") return "📁";
  if (first.type === "photo") return "🖼️";
  if (first.type === "text") return "📝";
  return "🎥";
}
async function sendSingleMethodPost(tg, chatId, post, headerTitle = "") {
  if (!post) return;
  const titleHtml = headerTitle ? `<b>${methodItemIcon(post)} ${escapeHtml(headerTitle)}</b>` : "";
  const capBody = post.caption ? (titleHtml ? `\n\n${escapeHtml(post.caption)}` : escapeHtml(post.caption)) : "";
  const fullCaption = `${titleHtml}${capBody}`.trim().slice(0, 1020);
  if (post.type === "text" && post.text) {
    const raw = String(post.text);
    const header = titleHtml ? `<blockquote>${titleHtml}</blockquote>\n\n` : "";
    const maxChunk = 3800;
    if ((header.length + raw.length) <= 4000) {
      await tg.sendMessage(chatId, `${header}${escapeHtml(raw)}`);
    } else {
      await tg.sendMessage(chatId, `${header}${escapeHtml(raw.slice(0, maxChunk))}`);
      for (let i = maxChunk; i < raw.length; i += maxChunk) {
        await tg.sendMessage(chatId, escapeHtml(raw.slice(i, i + maxChunk)));
      }
    }
    return;
  }
  if (post.file_id) {
    const isVideoDoc = post.type === "document" && (String(post.mime_type || "").toLowerCase().startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(String(post.file_name || "")));
    const methodMap = {
      document: ["sendDocument", "document", true],
      photo: ["sendPhoto", "photo", true],
      video: ["sendVideo", "video", true],
      animation: ["sendAnimation", "animation", true],
      voice: ["sendVoice", "voice", true],
      audio: ["sendAudio", "audio", true],
      video_note: ["sendVideoNote", "video_note", false],
      sticker: ["sendSticker", "sticker", false],
    };
    const [sendM, field, supportsCap] = isVideoDoc ? ["sendVideo", "video", true] : (methodMap[post.type] || ["sendVideo", "video", true]);
    if (!supportsCap && titleHtml) {
      await tg.sendMessage(chatId, titleHtml).catch(() => {});
    }
    const basePayload = {
      chat_id: chatId,
      [field]: post.file_id,
      ...(sendM === "sendVideo" ? { supports_streaming: true } : {}),
    };
    let sr = await tg.call(sendM, { ...basePayload, ...(supportsCap && fullCaption ? { caption: fullCaption, parse_mode: "HTML" } : {}) });
    if (!sr?.ok && supportsCap && fullCaption) {
      sr = await tg.call(sendM, basePayload);
    }
    if (!sr?.ok && isVideoDoc) {
      sr = await tg.call("sendDocument", { chat_id: chatId, document: post.file_id, ...(fullCaption ? { caption: fullCaption, parse_mode: "HTML" } : {}) });
    }
    if (sr?.ok) return;
    if (post.chat_id && post.message_id) {
      const cr = await tg.copyMessage(chatId, post.chat_id, post.message_id);
      if (cr?.ok) return;
    }
    await tg.sendMessage(chatId, `⚠️ এই মেথডটি পাঠানো যায়নি (<code>${escapeHtml(sr?.description || "Telegram media error")}</code>)। অ্যাডমিনকে আবার আপলোড করতে বলুন।`).catch(() => {});
    return;
  }
  if (post.chat_id && post.message_id) {
    await tg.copyMessage(chatId, post.chat_id, post.message_id);
    return;
  }
  if (post.url) {
    const lbl = titleHtml || "🔗 <b>Method Link</b>";
    await tg.sendMessage(chatId, lbl, { reply_markup: ikb([[btn("▶️ Open Link", { url: post.url, style: "primary" })]]) });
  }
}
async function sendMethodItemToChat(tg, chatId, item, showServiceBack = false) {
  const posts = getMethodPosts(item);
  if (!posts.length) return;
  if (posts.length === 1) {
    await sendSingleMethodPost(tg, chatId, posts[0], item.title || "Method");
  } else {
    await tg.sendMessage(chatId, `<blockquote><b>📂 ${escapeHtml(item.title || "Method")} (${posts.length}টি পোস্ট)</b></blockquote>`);
    for (const post of posts) {
      await sendSingleMethodPost(tg, chatId, post, "");
    }
  }
  if (showServiceBack) {
    await tg.sendMessage(chatId, "📌 অন্য সার্ভিসের মেথড দেখতে চাইলে নিচের বাটনে চাপুন:", {
      reply_markup: ikb([[btn("🔙 Back to Method Services", { callback_data: "open_method_hub", icon_custom_emoji_id: CUSTOM_EMOJIS.back, style: "primary" })]]),
    });
  }
}
function extractMethodPostFromMsg(msg, chatId) {
  const rawText = String(msg?.text || msg?.caption || "").trim();
  const baseMeta = {
    id: `p_${nowTs()}_${Math.floor(Math.random() * 900 + 100)}`,
    chat_id: String(chatId),
    message_id: Number(msg?.message_id || 0),
    ts: Number(msg?.date || nowTs()),
  };
  const post = { ...baseMeta };
  if (msg?.video?.file_id) {
    post.type = "video";
    post.file_id = msg.video.file_id;
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (msg?.voice?.file_id) {
    post.type = "voice";
    post.file_id = msg.voice.file_id;
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (msg?.audio?.file_id) {
    post.type = "audio";
    post.file_id = msg.audio.file_id;
    if (msg.audio.file_name || msg.audio.title) post.file_name = String(msg.audio.file_name || msg.audio.title);
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (msg?.video_note?.file_id) {
    post.type = "video_note";
    post.file_id = msg.video_note.file_id;
  } else if (msg?.sticker?.file_id) {
    post.type = "sticker";
    post.file_id = msg.sticker.file_id;
  } else if (msg?.animation?.file_id) {
    post.type = "animation";
    post.file_id = msg.animation.file_id;
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (msg?.document?.file_id) {
    post.type = "document";
    post.file_id = msg.document.file_id;
    if (msg.document.file_name) post.file_name = String(msg.document.file_name);
    if (msg.document.mime_type) post.mime_type = String(msg.document.mime_type);
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (Array.isArray(msg?.photo) && msg.photo.length) {
    post.type = "photo";
    post.file_id = msg.photo[msg.photo.length - 1].file_id;
    if (msg.caption) post.caption = String(msg.caption).trim();
  } else if (rawText && /^https?:\/\/\S+$/i.test(rawText)) {
    post.type = "url";
    post.url = rawText;
  } else if (rawText) {
    post.type = "text";
    post.text = rawText;
  } else {
    return null;
  }
  return post;
}
function getMethodVideoEntry(walletConfig, svc) {
  if (walletConfig?.method_videos_enabled === false || !svc) return null;
  const map = walletConfig?.method_videos || {};
  const norm = normalizeServiceName(svc);
  let val = map[svc] || map[norm] || null;
  if (!val) {
    const low = String(norm).toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k !== "__default__" && k.toLowerCase() === low && v) { val = v; break; }
    }
  }
  if (!val) return null;
  if (typeof val === "string") {
    const s = val.trim();
    return /^https?:\/\//i.test(s) ? { type: "url", url: s } : null;
  }
  if (typeof val === "object" && (val.file_id || val.text || val.url || (val.chat_id && val.message_id))) return val;
  return null;
}
function formatMethodPostLabel(p, idx) {
  const ico = methodItemIcon(p);
  let desc = "";
  if (p?.url) desc = String(p.url);
  else if (p?.type === "text") desc = String(p.text || "").replace(/\s+/g, " ");
  else if (p?.file_name) desc = String(p.file_name);
  else if (p?.caption) desc = String(p.caption).replace(/\s+/g, " ");
  else {
    const names = { video: "Video", voice: "Voice Message", audio: "Audio", video_note: "Video Note", sticker: "Sticker", document: "File", photo: "Image" };
    desc = names[p?.type] || "Post";
  }
  const shortDesc = desc.length > 22 ? `${desc.slice(0, 20)}..` : desc;
  return `${idx + 1}. ${ico} ${shortDesc}`;
}
function buildMethodPostManageRows(item, maxPosts = 25) {
  const posts = getMethodPosts(item);
  const rows = [];
  const total = posts.length;
  for (let idx = 0; idx < total && idx < maxPosts; idx++) {
    const p = posts[idx];
    const row = [btn(formatMethodPostLabel(p, idx), { callback_data: `adm_cmv_pview|${item.id}|${idx}`, style: "primary" })];
    if (total > 1 && idx > 0) row.push(btn("⬆️", { callback_data: `adm_cmv_pmove|${item.id}|${idx}|up`, style: "primary" }));
    if (total > 1 && idx < total - 1) row.push(btn("⬇️", { callback_data: `adm_cmv_pmove|${item.id}|${idx}|dn`, style: "primary" }));
    row.push(btn("🗑️", { callback_data: `adm_cmv_pdel|${item.id}|${idx}`, style: "danger" }));
    rows.push(row);
  }
  if (total > 1) {
    rows.push([btn("🔄 উল্টান (Reverse Order)", { callback_data: `adm_cmv_rev|${item.id}`, style: "primary" })]);
  }
  return rows;
}
function isServiceSelfNumMethodEnabled(walletConfig, svc) {
  if (!svc) return false;
  const disabledMap = walletConfig?.method_num_btn_disabled;
  if (!disabledMap || typeof disabledMap !== "object") return true;
  const norm = normalizeServiceName(svc);
  const lowSvc = String(svc).toLowerCase();
  const lowNorm = String(norm).toLowerCase();
  for (const [k, v] of Object.entries(disabledMap)) {
    if (v && (k.toLowerCase() === lowSvc || k.toLowerCase() === lowNorm)) return false;
  }
  return true;
}
function isServiceNumMethodEnabled(walletConfig, svc) {
  if (walletConfig?.method_videos_enabled === false || !svc) return false;
  return isServiceSelfNumMethodEnabled(walletConfig, svc);
}
function findMethodItemForService(methodLib, svc) {
  if (!Array.isArray(methodLib) || !svc) return null;
  const norm = normalizeServiceName(svc);
  const lowSvc = String(svc).toLowerCase();
  const lowNorm = String(norm).toLowerCase();
  const exactId = `svc_${lowSvc}`;
  const normId = `svc_${lowNorm}`;
  return methodLib.find((x) => {
    if (!x || !getMethodPosts(x).length) return false;
    const idLow = String(x.id || "").toLowerCase();
    const svcLow = String(x.service || "").toLowerCase();
    return idLow === exactId || idLow === normId || svcLow === lowSvc || svcLow === lowNorm;
  }) || null;
}
function buildServiceMethodBtn(walletConfig, svc, methodLib = null, platforms = {}) {
  if (!isServiceNumMethodEnabled(walletConfig, svc)) return null;
  const svcItem = findMethodItemForService(methodLib, svc);
  if (svcItem) {
    const [bTxt, bOpts] = serviceBtnProps(svc, platforms, { callback_data: `view_method|${svcItem.id}`, style: "primary" }, " Method");
    return btn(bTxt, bOpts);
  }
  const entry = getMethodVideoEntry(walletConfig, svc);
  if (!entry) return null;
  const [bTxt, bOpts] = serviceBtnProps(svc, platforms, { callback_data: `view_svc_method|${svc}`, style: "primary" }, " Method");
  return btn(bTxt, bOpts);
}
function buildMethodHubPayload(walletConfig = {}, methodLib = [], isAdmin = false, platforms = {}) {
  const customList = Array.isArray(methodLib) ? methodLib : [];
  const svcEnabled = walletConfig?.method_videos_enabled !== false;
  const rows = [];
  const shownSvcSet = new Set();
  for (const item of customList) {
    if (!item || !item.id) continue;
    const posts = getMethodPosts(item);
    if (!posts.length) continue;
    const mId = String(item.id);
    if (mId.startsWith("svc_")) {
      const svc = item.service || mId.slice(4);
      shownSvcSet.add(svc.toLowerCase());
      const badge = posts.length > 1 ? ` (${posts.length})` : "";
      const [bTxt, bOpts] = serviceBtnProps(svc, platforms, { callback_data: `view_method|${mId}`, style: "primary" }, badge);
      rows.push([btn(bTxt, bOpts)]);
    } else if (posts.length === 1 && posts[0].url && /^https?:\/\//i.test(String(posts[0].url))) {
      rows.push([btn(`${methodItemIcon(item)} ${item.title || "Method"}`, { url: String(posts[0].url), style: "primary" })]);
    } else {
      const badge = posts.length > 1 ? ` (${posts.length})` : "";
      rows.push([btn(`${methodItemIcon(item)} ${item.title || "Method"}${badge}`, { callback_data: `view_method|${mId}`, style: "primary" })]);
    }
  }
  if (svcEnabled && walletConfig?.method_videos && typeof walletConfig.method_videos === "object") {
    for (const svc of Object.keys(walletConfig.method_videos)) {
      if (svc === "__default__" || shownSvcSet.has(svc.toLowerCase())) continue;
      const entry = getMethodVideoEntry(walletConfig, svc);
      if (!entry) continue;
      const [bTxt, bOpts] = serviceBtnProps(svc, platforms, entry.url && /^https?:\/\//i.test(String(entry.url)) ? { url: String(entry.url), style: "success" } : { callback_data: `view_svc_method|${svc}`, style: "success" }, " Method");
      rows.push([btn(bTxt, bOpts)]);
    }
  }
  const hasContent = rows.length > 0;
  if (isAdmin) rows.push([btn("✏️ Post / Manage Method (Admin)", { callback_data: "adm_method_videos_menu", style: "success" })]);
  if (!hasContent) {
    return ["🎬 <b>Method</b>\n\n📹 <i>বর্তমানে কোনো সার্ভিসের মেথড যুক্ত করা হয়নি। অ্যাডমিন পোস্ট যোগ করলে এখানে দেখতে পাবেন।</i>", rows.length ? ikb(rows) : null];
  }
  return [`🎬 <b>Select Service Method (${rows.length - (isAdmin ? 1 : 0)})</b>\n\nআপনি কোন সার্ভিসের মেথড (ভিডিও, ভয়েস, ছবি, ফাইল ও গাইড) দেখতে চান তা নিচ থেকে সিলেক্ট করুন:`, ikb(rows)];
}
async function openMethodHubForUser(db, tg, chatId, uid, env, walletConfig, platforms = {}) {
  const methodLib = await db.getFreshMethodLibrary(walletConfig);
  const isAdm = isAdminUser(uid, env, walletConfig);
  const [mTxt, mKb] = buildMethodHubPayload(walletConfig, methodLib, isAdm, platforms);
  await tg.sendMessage(chatId, mTxt, mKb ? { reply_markup: mKb } : {});
}
async function renderAdminServiceMethodMenu(db, tg, chatId, msgId, uid, svc, walletConfig, platforms) {
  const mId = `svc_${svc}`;
  const [list, u] = await Promise.all([db.getFreshMethodLibrary(walletConfig), db.getUser(uid)]);
  if (u) {
    u.pending_action = { action: "adm_cmv_media", methodId: mId, title: `${svc} Method`, service: svc };
    await db.saveUser(uid, u);
  }
  const item = list.find((x) => String(x?.id || "") === mId);
  const posts = item ? getMethodPosts(item) : [];
  const hasNumVid = Boolean(getMethodVideoEntry(walletConfig, svc));
  const globalOn = walletConfig?.method_videos_enabled !== false;
  const selfOn = isServiceSelfNumMethodEnabled(walletConfig, svc);
  const rows = [];
  if (posts.length) {
    rows.push(...buildMethodPostManageRows(item, 25));
    rows.push([btn("▶️ Preview All", { callback_data: `view_method|${mId}`, style: "primary" }), btn(`📢 Notify Users (${posts.length})`, { callback_data: `adm_cmv_notify|${mId}`, style: "success" })]);
    rows.push([btn("✅ Save & Finish", { callback_data: `adm_cmv_done|${mId}`, style: "success" }), btn("🗑️ Clear All", { callback_data: `adm_cmv_del|${mId}`, style: "danger" })]);
  } else {
    rows.push([btn("✅ Done", { callback_data: `adm_cmv_done|${mId}`, style: "primary" })]);
  }
  rows.push([
    btn(selfOn ? "🟢 Number Below: ON" : "🔴 Number Below: OFF", { callback_data: `adm_cmv_num_tog|${svc}`, style: selfOn ? "success" : "danger" }),
    btn(`📹 Number Video${hasNumVid ? " ✅" : ""}`, { callback_data: `adm_mv_svc|${svc}`, style: hasNumVid ? "success" : "primary" }),
  ]);
  rows.push([btn("🔙 Back to Services", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const numBtnLine = !globalOn
    ? "🔴 <b>নাম্বারের নিচে বাটন:</b> গ্লোবালি বন্ধ (Global OFF)"
    : (selfOn ? "🟢 <b>নাম্বারের নিচে বাটন:</b> চালু (এই সার্ভিসের নাম্বারের নিচে দেখাবে)" : "🔴 <b>নাম্বারের নিচে বাটন:</b> বন্ধ (এই সার্ভিসের নাম্বারের নিচে দেখাবে না)");
  const svcHeader = `${getPlatformEmojiHtml(svc, platforms)} <b>${escapeHtml(svc)} Method (${posts.length}টি পোস্ট)</b>`;
  const txt = `${svcHeader}\n${numBtnLine}\n\n`
    + `এখন সরাসরি এখানে <b>${escapeHtml(svc)}</b>-এর জন্য যা খুশি পাঠান (১ম পোস্ট উপরে ও নতুন পোস্ট নিচে যুক্ত হবে):\n`
    + `🎥 <b>ভিডিও</b> • 📝 <b>টেক্সট</b> • 🖼️ <b>ইমেজ</b> • 🎤 <b>ভয়েস</b> • 📁 <b>ফাইল</b>\n\n`
    + (posts.length ? `👇 <b>${escapeHtml(svc)}-এর পোস্টগুলো:</b> (প্রিভিউ দেখতে নামে চাপুন, মুছতে পাশে <b>🗑️ Delete</b> চাপুন)` : `<i>এখনো ${escapeHtml(svc)}-এর জন্য কোনো পোস্ট দেওয়া হয়নি — এখনই নিচে মেসেজ/ভিডিও পাঠান!</i>`);
  await tg.safeEditMessage(chatId, msgId, txt, ikb(rows));
}

function getMethodVideoUrl(walletConfig, svc) {
  const entry = getMethodVideoEntry(walletConfig, svc);
  return entry?.url && /^https?:\/\//i.test(String(entry.url)) ? String(entry.url) : "";
}

function stripDialPrefix(numStr, dial = "") {
  const s = String(numStr || "").trim().replace(/^\+/, "");
  if (dial && s.startsWith(dial) && s.length > dial.length + 3) return s.slice(dial.length);
  const [d, rest] = extractCountryCode(s);
  if (d !== "unknown" && rest.length >= 4) return rest;
  return s;
}

async function deliverNumbersToUser(db, tg, chatId, msgId, uid, svc, ccode, walletConfig, platforms, ctx = null, stripCodeOverride = null) {
  if (isServiceCountryHidden(walletConfig, svc, ccode)) {
    const notice = `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.trash, "🚫")} Numbers Temporarily Unavailable</b>\n\n${getPlatformEmojiHtml(svc, platforms)} <b>Service:</b> ${svc}\n${getCountryFlagEmoji(ccode)} <b>Country:</b> ${getCountryDisplayName(ccode)}\n\nPlease select another country!</blockquote>`;
    const kb = ikb([[btn("🌍 Select Other Country", { callback_data: `country_list|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.globe })]]);
    if (msgId) await tg.safeEditMessage(chatId, msgId, notice, kb); else await tg.sendMessage(chatId, notice, { reply_markup: kb });
    return;
  }
  const reqLimit = getCountryNumberLimit(walletConfig, ccode);
  const [popped, user, methodLib] = await Promise.all([
    db.popNumbers(svc, ccode, reqLimit, ctx),
    db.getUser(uid),
    walletConfig?.method_videos_enabled !== false ? db.getMethodLibrary(walletConfig) : Promise.resolve([]),
  ]);
  if (!popped.length) {
    const kb = ikb([[btn("🔙 Back", { callback_data: `country_list|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]);
    const m = `❌ No numbers left for <b>${svc}</b> (${getCountryDisplayName(ccode)}).`;
    if (msgId) await tg.safeEditMessage(chatId, msgId, m, kb); else await tg.sendMessage(chatId, m, { reply_markup: kb });
    return;
  }
  const holdSec = getHoldSeconds(walletConfig);
  const now = nowTs(), exp = now + holdSec, fullNums = [], soldItems = [];
  for (const raw of popped) {
    const fmt = formatNumber(raw, ccode);
    fullNums.push(fmt);
    soldItems.push({ number: fmt, clean_number: fmt.replace(/[^\d]/g, ""), service: svc, country: ccode, user_id: String(uid), ts: now, expires_at: exp });
  }
  const cachedCnt = globalThis._numSummaryCache?.data?.[svc]?.[ccode];
  let hasMore = cachedCnt !== undefined ? Number(cachedCnt || 0) > 0 : null;
  const bgSaveOps = [db.addSoldBatch(soldItems)];
  if (user && (user.service !== svc || user.country !== ccode || (now - Number(user.last_seen || 0)) >= 180)) {
    user.service = svc; user.country = ccode; user.last_seen = now;
    const saveP = db.saveUser(uid, user);
    if (ctx?.waitUntil) ctx.waitUntil(saveP); else bgSaveOps.push(saveP);
  }
  if (hasMore === null) {
    const [moreRows] = await Promise.all([db.getNumbersList(svc, ccode, 1), Promise.all(bgSaveOps)]);
    bgSaveOps.length = 0;
    hasMore = Boolean(moreRows?.length);
  }
  const [rawDial] = splitCountryProvider(ccode);
  const dial = /^\d+$/.test(rawDial) ? rawDial : (() => { const [d] = extractCountryCode(fullNums[0] || ""); return d !== "unknown" ? d : ""; })();
  const stripCode = stripCodeOverride !== null ? Boolean(stripCodeOverride) : Boolean(user?.hide_country_code);
  const msgHtml = `<blockquote><b>╭──────── ⋆⋅☆⋅⋆ ────────╮</b>\n<b>  ${getCountryFlagEmoji(dial || rawDial)} ${getCountryDisplayName(ccode)} Fresh Number</b>\n<b>   ${getPlatformEmojiHtml(svc, platforms)} ${svc} • <tg-emoji emoji-id="5978841844673416652">⏳</tg-emoji> ${Math.round(holdSec / 60)}M</b>\n<b>   <tg-emoji emoji-id="6282702779341346176">🔄</tg-emoji> Refreshed: ${formatBdClock(now)}</b>\n<b>╰──────── ⋆⋅☆⋅⋆ ────────╯</b></blockquote>`;
  const rows = fullNums.map((n) => {
    const dispNum = (stripCode && dial) ? stripDialPrefix(n, dial) : n;
    return [btn(dispNum, { copy_text: dispNum, icon_custom_emoji_id: CUSTOM_EMOJIS.number_copy, style: "success" })];
  });
  const mvBtn = buildServiceMethodBtn(walletConfig, svc, methodLib, platforms);
  if (mvBtn) rows.push([mvBtn]);
  const rowB = [];
  if (hasMore) rowB.push(btn("🔄 Change", { callback_data: `refresh|${svc}|${ccode}`, icon_custom_emoji_id: "6282702779341346176", style: "primary" }));
  rowB.push(btn("🌍 Country", { callback_data: `country_list|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.globe, style: "primary" }));
  rows.push(rowB);
  const otpGroupUrl = String(walletConfig?.channel_logs?.otp_group?.channel_url || "").trim();
  const showOtpGroup = /^https?:\/\//i.test(otpGroupUrl) && walletConfig?.show_otp_group_btn !== false;
  const rowMid = [];
  if (showOtpGroup) {
    rowMid.push(btn("📩 OTP Group", { url: otpGroupUrl, icon_custom_emoji_id: CUSTOM_EMOJIS.otp_group, style: "primary" }));
  }
  if (dial) {
    rowMid.push(stripCode
      ? btn("✅ Add Code", { callback_data: `cc_tog|on|${dial}`, icon_custom_emoji_id: CUSTOM_EMOJIS.check, style: "success" })
      : btn("❌ Remove Code", { callback_data: `cc_tog|off|${dial}`, icon_custom_emoji_id: CUSTOM_EMOJIS.cross, style: "danger" }));
  }
  if (rowMid.length) rows.push(rowMid);
  if (walletConfig?.show_check_otp_btn !== false && walletConfig?.otp_inbox_api?.enabled && (walletConfig.otp_inbox_api.apis || []).some((a) => a.enabled)) {
    rows.push([btn("📩 Check OTP", { callback_data: "user_check_otp", style: "primary" })]);
  }
  const sendP = msgId ? tg.safeEditMessage(chatId, msgId, msgHtml, ikb(rows)) : tg.sendMessage(chatId, msgHtml, { reply_markup: ikb(rows) });
  await Promise.all([...bgSaveOps, sendP]);
  triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx, 27000, 2000);
}

function getBulkCooldownRemaining(user) {
  const cdMins = Math.max(0, Number(user?.bulk_cooldown_mins || 0));
  if (!cdMins || !user?.last_bulk_ts) return 0;
  const rem = Math.ceil(Number(user.last_bulk_ts) + cdMins * 60 - nowTs());
  return rem > 0 ? rem : 0;
}
function formatDurationShort(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return m > 0 ? (r > 0 ? `${m}m ${r}s` : `${m}m`) : `${r}s`;
}

function getBulkAllowedServicesSet(walletConfig) {
  const raw = Array.isArray(walletConfig?.bulk_allowed_services) ? walletConfig.bulk_allowed_services : [];
  return new Set(raw.map((s) => String(s || "").trim()).filter(Boolean));
}
function isBulkServiceAllowed(walletConfig, svc) {
  return getBulkAllowedServicesSet(walletConfig).has(String(svc || "").trim());
}
function adminBulkServicesView(walletConfig, platforms) {
  const keys = Object.keys(platforms || {});
  const allowed = getBulkAllowedServicesSet(walletConfig);
  const rows = [];
  for (let i = 0; i < keys.length; i += 2) {
    rows.push(keys.slice(i, i + 2).map((s, j) => {
      const idx = i + j;
      const on = allowed.has(s);
      return btn(`${on ? "🟢" : "🔴"} ${s} ${on ? "✅" : "❌"}`, { callback_data: `adm_bulk_svc_tog|${idx}`, style: on ? "success" : "danger" });
    }));
  }
  rows.push([
    btn("✅ Enable All", { callback_data: "adm_bulk_svc_all|on", style: "success" }),
    btn("🚫 Disable All", { callback_data: "adm_bulk_svc_all|off", style: "danger" }),
  ]);
  rows.push([
    btn("🌐 Services List", { callback_data: "adm_platforms_menu", style: "primary" }),
    btn("🟢 Bulk Manage", { callback_data: "adm_bulk_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
  ]);
  const activeNames = keys.filter((s) => allowed.has(s));
  const text = `🌐 <b>Bulk Number Services (${activeNames.length}/${keys.length})</b>\n\n• <b>Bulk Allowed:</b> ${activeNames.length ? activeNames.map((s) => `<code>${escapeHtml(s)}</code>`).join(", ") : "<i>None (কোনোটি চালু নেই)</i>"}\n\n<i>যেকোনো সার্ভিসে ট্যাপ করে সেটিতে বাল্ক নাম্বার নেওয়া ON/OFF করুন:</i>`;
  return { text, kb: ikb(rows) };
}
function adminPlatformManageView(svc, walletConfig, platforms) {
  const pObj = getPlatformObj(svc, platforms) || {};
  const norm = normalizeServiceName(svc);
  const rawEid = pObj.emoji_id || (!pObj.icon_cleared && PLATFORM_EMOJIS[norm]) || "";
  const normIcon = pObj.icon || "";
  const curRate = Number(walletConfig.service_rates?.[svc]?.global ?? 0.5).toFixed(2);
  const bulkOn = isBulkServiceAllowed(walletConfig, svc);
  const hasAny = Boolean(rawEid || normIcon || pObj.icon_url);
  const kb = ikb([
    [btn(bulkOn ? "🟢 Bulk Number: ON ✅" : "🔴 Bulk Number: OFF ❌", { callback_data: `adm_plat_bulk_tog|${svc}`, style: bulkOn ? "success" : "danger" })],
    [btn("😀 Set Normal Icon (সাধারণ)", { callback_data: `adm_plat_nicon|${svc}`, style: "success" }), btn("✨ Set Custom Emoji ID", { callback_data: `adm_plat_icon|${svc}`, style: "primary" })],
    ...(rawEid ? [[btn("🗑️ Remove Custom ID Only", { callback_data: `adm_plat_eid_clear|${svc}`, style: "danger" })]] : []),
    ...(hasAny ? [[btn("🧹 Clear All Icons", { callback_data: `adm_plat_icon_clear|${svc}`, style: "danger" })]] : []),
    [btn(`🗑️ Delete ${svc}`, { callback_data: `adm_del_plat_confirm|${svc}`, style: "danger" })],
    [btn("🔙 Back to Services", { callback_data: "adm_platforms_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
  ]);
  const text = `🌐 <b>Manage Service: ${escapeHtml(svc)}</b>\n\n• <b>Preview:</b> ${getPlatformEmojiHtml(svc, platforms)}\n• <b>Bulk Number:</b> ${bulkOn ? "🟢 ON (ইউজার বাল্ক নিতে পারবে)" : "🔴 OFF (বাল্ক নেওয়া যাবে না)"}\n• <b>Normal Icon (Fallback):</b> ${normIcon ? escapeHtml(normIcon) : "<i>Not Set</i>"}\n• <b>Custom Emoji ID:</b> ${rawEid ? `<code>${escapeHtml(rawEid)}</code>` : "<i>Not Set</i>"}${pObj.icon_url ? `\n• <b>Mini App URL:</b> <code>${escapeHtml(pObj.icon_url)}</code>` : ""}\n• <b>Reward Rate:</b> ৳${curRate} BDT\n\n<i>💡 উপরে Bulk Number বাটনে ক্লিক করে এই সার্ভিসে বাল্ক নাম্বার চালু বা বন্ধ করতে পারবেন।</i>`;
  return { text, kb };
}

async function deliverBulkNumbersToUser(db, tg, chatId, uid, svc, ccode, qty, walletConfig, platforms, ctx = null) {
  if (walletConfig?.bulk_system_enabled === false) {
    await tg.sendMessage(chatId, "🔴 <b>Bulk Number System</b> is currently disabled by Admin.");
    return;
  }
  if (!isBulkServiceAllowed(walletConfig, svc)) {
    await tg.sendMessage(chatId, `🚫 <b>${escapeHtml(svc)}</b> সার্ভিসে বর্তমানে বাল্ক নাম্বার নেওয়া বন্ধ রয়েছে।`);
    return;
  }
  if (isServiceCountryHidden(walletConfig, svc, ccode)) {
    await tg.sendMessage(chatId, `🚫 Numbers for <b>${escapeHtml(svc)}</b> (${escapeHtml(getCountryDisplayName(ccode))}) are temporarily unavailable.`);
    return;
  }
  const bulkRes = await withKeyLock(`bulk:${uid}`, async () => {
    const user = await db.getFreshUser(uid);
    const limit = Math.floor(Number(user?.bulk_limit || 0));
    if (!user?.bulk_enabled || limit <= 0) {
      const liveSupUrl = getLiveSupportUrl(walletConfig);
      const bRows = [[btn("📩 Send Approval Request", { callback_data: "bulk_req_start", style: "success" })]];
      if (liveSupUrl) bRows.push([btn("💬 Contact Admin", { url: liveSupUrl, style: "primary" }), btn("💬 Help Desk", { callback_data: "start_live_support", style: "primary" })]);
      else bRows.push([btn("💬 Contact Admin (Help Desk)", { callback_data: "start_live_support", style: "primary" })]);
      await tg.sendMessage(chatId, "🔒 <b>Bulk Number Access Required</b>\n\nঅ্যাডমিনের অ্যাপ্রুভাল ছাড়া বাল্ক নাম্বার নেওয়া যাবে না। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন বা নিচে রিকোয়েস্ট পাঠান:", {
        reply_markup: ikb(bRows),
      });
      return null;
    }
    const cdRem = getBulkCooldownRemaining(user);
    if (cdRem > 0) {
      const cdMins = Math.max(0, Number(user?.bulk_cooldown_mins || 0));
      await tg.sendMessage(chatId, `⏳ <b>Cooldown Active!</b>\n\nআপনি প্রতি <b>${cdMins} মিনিট</b> পরপর সর্বোচ্চ <b>${limit}টি</b> বাল্ক নাম্বার নিতে পারবেন।\nআবার নিতে পারবেন: <b>${formatDurationShort(cdRem)}</b> পর।`);
      return null;
    }
    const reqQty = Math.floor(Number(qty));
    if (isNaN(reqQty) || reqQty < 1 || reqQty > limit) {
      await tg.sendMessage(chatId, `❌ Invalid quantity. You can take between <b>1</b> and <b>${limit}</b> numbers at once.`);
      return null;
    }
    const popped = await db.popNumbers(svc, ccode, reqQty, ctx);
    if (!popped.length) {
      await tg.sendMessage(chatId, `❌ No numbers left in stock for <b>${escapeHtml(svc)}</b> (${escapeHtml(getCountryDisplayName(ccode))}).`, {
        reply_markup: ikb([[btn("🔙 Back to Countries", { callback_data: `bulk_svc|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]),
      });
      return null;
    }
    const holdSec = getHoldSeconds(walletConfig);
    const now = nowTs(), exp = now + holdSec, fullNums = [], soldItems = [];
    for (const raw of popped) {
      const fmt = formatNumber(raw, ccode);
      fullNums.push(fmt);
      soldItems.push({ number: fmt, clean_number: fmt.replace(/[^\d]/g, ""), service: svc, country: ccode, user_id: String(uid), ts: now, expires_at: exp });
    }
    await db.addSoldBatch(soldItems);
    user.service = svc; user.country = ccode; user.last_seen = now; user.last_bulk_ts = now;
    await db.saveUser(uid, user);
    return { fullNums, holdSec, cdMins: Math.max(0, Number(user?.bulk_cooldown_mins || 0)), limit };
  });
  if (!bulkRes) return;
  const { fullNums, holdSec, cdMins } = bulkRes;
  const [dial] = splitCountryProvider(ccode);
  const bytes = new TextEncoder().encode(fullNums.join("\n"));
  const otpGroupUrl = walletConfig?.channel_logs?.otp_group?.channel_url || "";
  const nextLine = cdMins > 0 ? `\n⏱️ <b>Next Batch:</b> After ${cdMins} minute(s)` : "";
  const caption = `<blockquote><b>🟢 Bulk Numbers Delivered</b>\n\n${getPlatformEmojiHtml(svc, platforms)} <b>Service:</b> ${escapeHtml(svc)}\n${getCountryFlagEmoji(dial)} <b>Country:</b> ${escapeHtml(getCountryDisplayName(ccode))}\n📦 <b>Quantity:</b> ${fullNums.length} numbers\n⏳ <b>Hold Time:</b> ${Math.round(holdSec / 60)} minutes${nextLine}</blockquote>`;
  const bulkBtns = [];
  const methodLib = walletConfig?.method_videos_enabled !== false ? await db.getMethodLibrary(walletConfig) : [];
  const bulkMvBtn = buildServiceMethodBtn(walletConfig, svc, methodLib, platforms);
  if (bulkMvBtn) bulkBtns.push([bulkMvBtn]);
  if (walletConfig?.show_check_otp_btn !== false && walletConfig?.otp_inbox_api?.enabled && (walletConfig.otp_inbox_api.apis || []).some((a) => a.enabled)) {
    bulkBtns.push([btn("📩 Check OTP", { callback_data: "user_check_otp", style: "primary" })]);
  }
  if (walletConfig?.show_otp_group_btn === true && otpGroupUrl) {
    bulkBtns.push([btn("👥 OTP Group", { url: otpGroupUrl, icon_custom_emoji_id: CUSTOM_EMOJIS.otp_group })]);
  }
  await tg.sendDocument(chatId, bytes, `${svc}_${ccode}_bulk_${fullNums.length}.txt`, caption, bulkBtns.length ? ikb(bulkBtns) : null);
  triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx, 25000, 2500);
}

function getCycleInfo(ts = null, st = {}) {
  const now = ts !== null ? ts : nowTs();
  const bdDate = new Date((now + 6 * 3600) * 1000); // Bangladesh Time (UTC+6)
  const todayKey = bdDate.toISOString().slice(0, 10);
  const dayStartBdMs = Date.UTC(bdDate.getUTCFullYear(), bdDate.getUTCMonth(), bdDate.getUTCDate());
  const dayEndUtcSec = Math.floor((dayStartBdMs + 86400000) / 1000) - 6 * 3600;
  const rem = Math.max(0, dayEndUtcSec - now);
  return {
    cycle_key: `day_${todayKey}`,
    day_keys: [todayKey],
    week_end_ts: dayEndUtcSec,
    rem_sec: rem,
    days_left: 0,
    hours_left: Math.floor(rem / 3600),
    mins_left: Math.floor((rem % 3600) / 60),
    label: "Today • Auto Payout 12:00 AM BD",
  };
}
async function checkAndAutoPayoutLeaderboard(db, tg = null, outCtx = null) {
  const now = nowTs();
  const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
  const yesterdayKey = new Date((now + 6 * 3600 - 86400) * 1000).toISOString().slice(0, 10);
  let [lb, walletConfig] = await Promise.all([db.getFreshLeaderboard(), db.getWalletConfig()]);
  try {
    if (lb.settings?.enabled === false) return false;
    const poolSetDay = String(lb.settings?.pool_set_day || "");
    const autoLiveDay = String(lb.settings?.auto_live_day || "");
    if (lb.last_payout_day === yesterdayKey) {
      if ((poolSetDay && poolSetDay !== todayKey) || (autoLiveDay && autoLiveDay !== todayKey)) {
        lb.settings.bonus_pool = 0;
        lb.settings.pool_set_day = "";
        lb.settings.auto_live_day = "";
        delete lb.settings.pool_source;
        await db.saveLeaderboard(lb);
      }
      await ensureTodayAutoLivePool(db, lb, walletConfig, now);
      return false;
    }
    let targetDay = yesterdayKey;
    const yHasOtps = Object.values(lb.daily_stats?.[yesterdayKey] || {}).some((c) => Number(c) > 0);
    const staleDay = (poolSetDay && poolSetDay < todayKey) ? poolSetDay : ((autoLiveDay && autoLiveDay < todayKey) ? autoLiveDay : "");
    if (!yHasOtps && staleDay && staleDay < yesterdayKey && !lb.history?.[staleDay] && Number(lb.settings?.bonus_pool ?? 0) > 0) {
      targetDay = staleDay;
    }
    const lockKey = `lb_payout_${targetDay}`;
    const lockRes = await db.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)").bind(lockKey, now).run();
    if ((lockRes?.meta?.changes || 0) !== 1) {
      const lockRow = await db.d1.prepare("SELECT ts FROM seen_api_msgs WHERE msg_key = ? LIMIT 1").bind(lockKey).first().catch(() => null);
      if (lockRow && (now - Number(lockRow.ts || 0)) < 30) {
        lb = await db.getFreshLeaderboard();
        await ensureTodayAutoLivePool(db, lb, walletConfig, now);
        return false;
      }
      await db.d1.prepare("UPDATE seen_api_msgs SET ts = ? WHERE msg_key = ?").bind(now, lockKey).run().catch(() => {});
    }
    await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [targetDay]);
    const cfg = getLeaderboardConfig(lb);
    const isTodayManual = poolSetDay === todayKey && Number(lb.settings?.bonus_pool ?? 0) > 0 && lb.settings?.pool_source === "manual";
    const preservedTodayPool = isTodayManual ? Math.max(0, Number(lb.settings?.bonus_pool ?? 0)) : 0;
    let pool = isTodayManual ? 0 : ((staleDay === targetDay || (!poolSetDay && !autoLiveDay)) ? Math.max(0, Number(lb.settings?.bonus_pool ?? 0)) : 0);
    if (cfg.auto_pool_enabled && cfg.auto_pool_percent > 0 && !(poolSetDay === targetDay && lb.settings?.pool_source === "manual" && Number(lb.settings?.bonus_pool ?? 0) > 0)) {
      const yPool = calcAutoPoolShare(lb.daily_payouts?.[targetDay] || 0, cfg.auto_pool_percent);
      if (yPool > pool) pool = yPool;
    }
    const yStats = lb.daily_stats?.[targetDay] || {};
    const minOtps = Number(cfg.min_otps_for_bonus || 0);
    const top5 = Object.entries(yStats).filter(([, c]) => Number(c) > 0).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 5);
    const winners = [];
    if (pool > 0 && top5.length > 0 && !lb.history?.[targetDay]) {
      const winMap = await db.getUsersBatch(top5.map(([wUid]) => wUid));
      for (let i = 0; i < top5.length; i++) {
        const [winUid, winOtps] = top5[i];
        if (minOtps > 0 && Number(winOtps || 0) < minOtps) continue;
        const pct = Number(cfg.rank_percents[i] || 0);
        const reward = Number(((pool * pct) / 100).toFixed(4));
        if (reward <= 0) continue;
        const wu = winMap.get(String(winUid));
        if (!wu) continue;
        wu.balance = Number((Number(wu.balance || 0) + reward).toFixed(4));
        await db.saveUser(winUid, wu);
        winners.push({ rank: i + 1, uid: String(winUid), otps: Number(winOtps), pct, reward });
        if (tg) {
          const wCur = getUserCurrency(wu, walletConfig);
          await tg.sendMessage(
            winUid,
            `🏆 <b>Today Leaderboard Bonus Credited!</b>\n\n`
            + `🥇 <b>Rank:</b> #${i + 1} (${winOtps} OTPs)\n`
            + `🎁 <b>Bonus (${pct}%):</b> +${fmtDualCurrency(reward, wCur, walletConfig)}\n`
            + `💰 <b>New Wallet Balance:</b> ${fmtDualCurrency(wu.balance, wCur, walletConfig)}\n`
            + `📅 <b>Cycle Date:</b> <code>${targetDay}</code>`
          ).catch(() => {});
        }
      }
    }
    if (!lb.history || typeof lb.history !== "object") lb.history = {};
    if (winners.length > 0) lb.history[targetDay] = { pool, paid_at: now, winners };
    const hKeys = Object.keys(lb.history).sort();
    if (hKeys.length > 14) for (const k of hKeys.slice(0, hKeys.length - 14)) delete lb.history[k];
    for (const mapName of ["daily_stats", "daily_payouts", "daily_service_payouts"]) {
      const m = lb[mapName];
      if (m && typeof m === "object") {
        const ks = Object.keys(m).sort();
        if (ks.length > 30) for (const k of ks.slice(0, ks.length - 30)) delete m[k];
      }
    }
    lb.settings.bonus_pool = isTodayManual ? preservedTodayPool : 0;
    lb.settings.pool_set_day = isTodayManual ? todayKey : "";
    lb.settings.auto_live_day = "";
    if (!isTodayManual) delete lb.settings.pool_source;
    lb.last_payout_day = yesterdayKey;
    await db.saveLeaderboard(lb);
    await ensureTodayAutoLivePool(db, lb, walletConfig, now);
    return true;
  } finally {
    if (outCtx) { outCtx.lb = lb; outCtx.walletConfig = walletConfig; }
  }
}
function parseLiveTime(raw) {
  const bnDigits = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
  const s = String(raw || "").replace(/[০-৯]/g, (ch) => bnDigits[ch] || ch).trim().toLowerCase();
  const m = s.match(/^(\d{1,2})(?:[:.](\d{1,2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] !== undefined ? parseInt(m[2], 10) : 0;
  const ap = m[3] || "";
  if (isNaN(h) || isNaN(min) || min < 0 || min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
async function applyLeaderboardLiveTime(db, walletConfig, norm) {
  const lb = await db.getFreshLeaderboard();
  const now = nowTs();
  const bdDate = new Date((now + 6 * 3600) * 1000);
  const nowBdMins = bdDate.getUTCHours() * 60 + bdDate.getUTCMinutes();
  const [nh, nm] = norm.split(":").map(Number);
  lb.settings.auto_live_time = norm;
  lb.settings.pool_set_day = "";
  lb.settings.auto_live_day = "";
  delete lb.settings.pool_source;
  const startedNow = nowBdMins >= nh * 60 + nm;
  if (!startedNow) lb.settings.bonus_pool = 0;
  await db.saveLeaderboard(lb);
  if (startedNow) await ensureTodayAutoLivePool(db, lb, walletConfig, now);
  return { lb, disp: formatLiveTime12h(norm), startedNow };
}
function formatLiveTime12h(hhmm) {
  const norm = parseLiveTime(hhmm) || "17:00";
  const [hh, mm] = norm.split(":").map(Number);
  const ap = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${ap}`;
}
function calcAutoPoolShare(payout, pct) {
  const raw = (Math.max(0, Number(payout || 0)) * Math.max(0, Number(pct || 0))) / 100;
  if (raw <= 0) return 0;
  return raw < 0.01 ? Number(raw.toFixed(4)) : Number(raw.toFixed(2));
}
async function ensureTodayAutoLivePool(db, lb, walletConfig, now = nowTs()) {
  const cfg = getLeaderboardConfig(lb);
  const bdDate = new Date((now + 6 * 3600) * 1000);
  const todayKey = bdDate.toISOString().slice(0, 10);
  const poolSetDay = String(lb.settings?.pool_set_day || "");
  const autoLiveDay = String(lb.settings?.auto_live_day || "");
  const isManualPoolToday = poolSetDay === todayKey && Number(lb.settings?.bonus_pool || 0) > 0 && lb.settings?.pool_source === "manual";
  if (isManualPoolToday) return false;
  if ((poolSetDay && poolSetDay !== todayKey) || (poolSetDay === todayKey && lb.settings?.pool_source !== "manual") || (autoLiveDay && autoLiveDay !== todayKey) || (lb.settings?.pool_source === "yday") || (!poolSetDay && !autoLiveDay && Number(lb.settings?.bonus_pool || 0) > 0 && (!cfg.enabled || !cfg.auto_pool_enabled || cfg.auto_pool_percent <= 0))) {
    lb.settings.bonus_pool = 0;
    lb.settings.pool_set_day = "";
    lb.settings.auto_live_day = "";
    if (lb.settings?.pool_source !== "auto") delete lb.settings.pool_source;
    await db.saveLeaderboard(lb);
  }
  if (!cfg.enabled || !cfg.auto_pool_enabled || cfg.auto_pool_percent <= 0) return false;
  const [lh, lm] = cfg.auto_live_time.split(":").map(Number);
  const nowBdMins = bdDate.getUTCHours() * 60 + bdDate.getUTCMinutes();
  const liveMins = lh * 60 + lm;
  if (nowBdMins < liveMins) {
    if (Number(lb.settings?.bonus_pool || 0) !== 0 || lb.settings?.auto_live_day) {
      lb.settings.bonus_pool = 0;
      lb.settings.auto_live_day = "";
      await db.saveLeaderboard(lb);
    }
    return false;
  }
  await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
  const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
  const share = calcAutoPoolShare(todayPayout, cfg.auto_pool_percent);
  if (Number(lb.settings?.bonus_pool || 0) !== share || String(lb.settings?.auto_live_day || "") !== todayKey) {
    lb.settings.bonus_pool = share;
    lb.settings.auto_live_day = todayKey;
    await db.saveLeaderboard(lb);
    return true;
  }
  return false;
}
const DEFAULT_LB_PENDING_TEXT = "ওটিপি কাউন্ট হচ্ছে...";
const DEFAULT_LB_COUNTING_TEXT = "বোনাস যোগ হবে রাত ১২ টা পর্যন্ত";
function getLeaderboardConfig(lb) {
  const st = lb?.settings || {};
  const bonusPool = Math.max(0, Number(st.bonus_pool ?? 0));
  const rawPcts = Array.isArray(st.rank_percents) && st.rank_percents.length >= 5 ? st.rank_percents : [40, 30, 20, 6, 4];
  const rankPercents = rawPcts.slice(0, 5).map((x) => Math.max(0, Number(x || 0)));
  const pendingText = String(st.pending_text || "").trim() || DEFAULT_LB_PENDING_TEXT;
  const countingText = String(st.counting_text || "").trim() || DEFAULT_LB_COUNTING_TEXT;
  return {
    enabled: st.enabled !== false,
    bonus_pool: bonusPool,
    auto_pool_enabled: st.auto_pool_enabled !== false,
    auto_pool_percent: Math.max(0, Math.min(100, Number(st.auto_pool_percent ?? 10))),
    auto_live_time: parseLiveTime(st.auto_live_time) || "17:00",
    auto_live_day: String(st.auto_live_day || ""),
    rank_percents: rankPercents,
    pending_text: pendingText,
    counting_text: countingText,
    top_display_count: 10,
    top_winners_count: 5,
    min_otps_for_bonus: st.min_otps_for_bonus !== undefined ? Math.max(0, Math.floor(Number(st.min_otps_for_bonus || 0))) : 50,
    reward_text: st.reward_text || "",
    requirements: st.requirements || DEFAULT_LEADERBOARD.settings.requirements,
  };
}
async function syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, dayKeys = []) {
  if (!lb || !dayKeys.length) return lb;
  const nowMs = Date.now();
  const syncMap = globalThis._lastLbDaySync || (globalThis._lastLbDaySync = new Map());
  const curTodayKey = new Date((nowTs() + 6 * 3600) * 1000).toISOString().slice(0, 10);
  let dirty = false;
  for (const dk of dayKeys) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dk || ""))) continue;
    const ttlMs = dk === curTodayKey ? 120000 : 600000;
    const prevSync = syncMap.get(dk) || 0;
    if (prevSync && (nowMs - prevSync < ttlMs)) continue;
    const statMap = lb.daily_stats?.[dk] || {};
    const statCount = Object.values(statMap).reduce((s, v) => s + Number(v || 0), 0);
    const curSvcMap = lb.daily_service_payouts?.[dk] || {};
    const recordedSvcCount = Object.values(curSvcMap).reduce((s, d) => s + Number(d?.otps || 0), 0);
    const recordedPayout = Math.max(0, Number(lb.daily_payouts?.[dk] || 0));
    if (recordedSvcCount > 0 && recordedSvcCount >= statCount && recordedPayout > 0) { syncMap.set(dk, nowMs); continue; }
    const startSec = Math.floor(Date.parse(`${dk}T00:00:00Z`) / 1000) - 6 * 3600;
    const endSec = startSec + 86400;
    const res = await db.d1.prepare("SELECT country, service, user_id FROM otp_events WHERE inbox = 1 AND ts >= ? AND ts < ?").bind(startSec, endSec).all().catch(() => null);
    syncMap.set(dk, nowMs);
    const rows = res?.results || [];
    if (!rows.length) continue;
    const uIds = [...new Set(rows.map((r) => String(r.user_id || "")).filter((id) => id && id !== "No User"))];
    const uMap = await db.getUsersBatch(uIds);
    let totalPayout = 0;
    const newSvcMap = {};
    const d1UserCounts = {};
    for (const r of rows) {
      const svc = normalizeServiceName(r.service || "Unknown");
      const uidStr = String(r.user_id || "");
      if (uidStr && uidStr !== "No User") d1UserCounts[uidStr] = (d1UserCounts[uidStr] || 0) + 1;
      const uData = (uidStr && uidStr !== "No User") ? (uMap.get(uidStr) || null) : null;
      const rate = getRewardRate(walletConfig, svc, r.country || "", uData);
      totalPayout += rate;
      const prev = newSvcMap[svc] || { otps: 0, payout: 0 };
      newSvcMap[svc] = { otps: prev.otps + 1, payout: Number((prev.payout + rate).toFixed(4)) };
    }
    const newPayout = Number(totalPayout.toFixed(4));
    const missingUserStats = Object.entries(d1UserCounts).some(([uId, cnt]) => Number(statMap[uId] || 0) < cnt);
    if (rows.length !== recordedSvcCount || Math.abs(newPayout - recordedPayout) > 0.0001 || rows.length > statCount || missingUserStats) {
      if (!lb.daily_payouts) lb.daily_payouts = {};
      if (!lb.daily_service_payouts) lb.daily_service_payouts = {};
      if (!lb.daily_stats) lb.daily_stats = {};
      if (!lb.daily_stats[dk]) lb.daily_stats[dk] = {};
      lb.daily_payouts[dk] = newPayout;
      lb.daily_service_payouts[dk] = newSvcMap;
      for (const [uId, cnt] of Object.entries(d1UserCounts)) {
        lb.daily_stats[dk][uId] = Math.max(Number(lb.daily_stats[dk][uId] || 0), cnt);
      }
      dirty = true;
    }
  }
  if (dirty) await db.saveLeaderboard(lb);
  return lb;
}
async function getLeaderboardAppData(db, uid, tg = null, forceFresh = false) {
  const now = nowTs();
  const curTodayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
  const cachedLb = globalThis._lbBoardCache;
  if (!forceFresh && cachedLb && (Date.now() - cachedLb.ts < 10000) && cachedLb.dayKey === curTodayKey) {
    const uStr = uid ? String(uid) : "";
    let meUser = uStr ? (cachedLb.userMap?.get(uStr) || null) : null;
    if (uStr && !meUser) meUser = await db.getUser(uStr);
    const cur = getUserCurrency(meUser, cachedLb.walletConfig);
    return {
      ...cachedLb.board,
      currency: cur,
      me: uid ? {
        uid: uStr,
        name: meUser?.name || "User",
        balance: Number(meUser?.balance || 0),
        currency: cur,
        otps: cachedLb.aggStats[uStr] || 0,
        rank: cachedLb.rankMap.get(uStr) ?? null,
        tier: calculateUserLevel(cachedLb.lb, uid, cachedLb.board.cycle.cycle_key),
      } : null,
    };
  }
  const payoutCtx = {};
  await checkAndAutoPayoutLeaderboard(db, tg, payoutCtx).catch(() => {});
  let lb = payoutCtx.lb, walletConfig = payoutCtx.walletConfig;
  if (!lb || !walletConfig) {
    [lb, walletConfig] = await Promise.all([db.getFreshLeaderboard(), db.getWalletConfig()]);
    await ensureTodayAutoLivePool(db, lb, walletConfig, now).catch(() => {});
  }
  const cfg = getLeaderboardConfig(lb);
  const usdRate = getUsdRate(walletConfig);
  const ci = getCycleInfo(now, lb.settings || {});
  const todayKey = (ci.day_keys && ci.day_keys[0]) || curTodayKey;
  const bdNow = new Date((now + 6 * 3600) * 1000);
  const dayStartBdMs = Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), bdNow.getUTCDate());
  const [lh, lm] = cfg.auto_live_time.split(":").map(Number);
  const liveStarted = (bdNow.getUTCHours() * 60 + bdNow.getUTCMinutes()) >= (lh * 60 + lm);
  const liveTs = Math.floor((dayStartBdMs + (lh * 60 + lm) * 60000) / 1000) - 6 * 3600;
  const liveRemSec = Math.max(0, liveTs - now);
  const aggStats = {};
  for (const dk of ci.day_keys || []) {
    const ds = lb.daily_stats?.[dk] || {};
    for (const [uId, c] of Object.entries(ds)) aggStats[uId] = (aggStats[uId] || 0) + Number(c || 0);
  }
  const todayOtps = Math.max(
    Object.values(lb.daily_stats?.[todayKey] || {}).reduce((s, v) => s + Number(v || 0), 0),
    Object.values(lb.daily_service_payouts?.[todayKey] || {}).reduce((s, d) => s + Number(d?.otps || 0), 0)
  );
  const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
  const todayAutoPool = calcAutoPoolShare(todayPayout, cfg.auto_pool_percent);
  const isManualPoolToday = (String(lb.settings?.pool_set_day || "") === todayKey) && Number(cfg.bonus_pool || 0) > 0 && lb.settings?.pool_source === "manual";
  const effectiveBonusPool = (liveStarted && cfg.auto_pool_enabled && cfg.auto_pool_percent > 0 && !isManualPoolToday)
    ? Math.max(cfg.bonus_pool, todayAutoPool)
    : cfg.bonus_pool;
  const minReq = Number(cfg.min_otps_for_bonus || 0);
  const sorted = Object.entries(aggStats)
    .filter(([, c]) => Number(c || 0) > 0)
    .sort((a, b) => b[1] - a[1]);
  const rankMap = new Map();
  sorted.forEach(([uId], idx) => rankMap.set(String(uId), idx + 1));
  const topSlice = sorted.slice(0, cfg.top_display_count);
  const fetchUids = topSlice.map(([uId]) => uId);
  if (uid) fetchUids.push(uid);
  const userMap = await db.getUsersBatch(fetchUids);
  const top10 = topSlice.map(([uId, cnt], i) => {
    const u = userMap.get(String(uId));
    const pct = i < 5 ? Number(cfg.rank_percents[i] || 0) : 0;
    const eligible = minReq <= 0 || Number(cnt || 0) >= minReq;
    const bonus = (i < 5 && eligible) ? Number(((effectiveBonusPool * pct) / 100).toFixed(4)) : 0;
    return {
      rank: i + 1,
      uid: String(uId),
      name: u?.name || `User_${String(uId).slice(-4)}`,
      otps: cnt,
      pct,
      eligible,
      bonus,
      balance: Number(u?.balance || 0),
      tier: calculateUserLevel(lb, uId, ci.cycle_key),
    };
  });
  const board = {
    ok: true,
    enabled: cfg.enabled,
    dual_currency_enabled: isDualCurrencyEnabled(walletConfig),
    usd_rate: usdRate,
    bonus_pool: effectiveBonusPool,
    min_otps_for_bonus: minReq,
    auto_pool_enabled: cfg.auto_pool_enabled,
    auto_pool_percent: cfg.auto_pool_percent,
    auto_live_time: cfg.auto_live_time,
    auto_live_time_12h: formatLiveTime12h(cfg.auto_live_time),
    live_started: liveStarted,
    live_ts: liveTs,
    live_rem_sec: liveRemSec,
    today_otps: todayOtps,
    today_payout: Number(todayPayout.toFixed(2)),
    today_auto_pool: todayAutoPool,
    rank_percents: cfg.rank_percents,
    pending_text: cfg.pending_text,
    counting_text: cfg.counting_text,
    cycle: ci,
    requirements: cfg.requirements,
    top10,
  };
  globalThis._lbBoardCache = { ts: Date.now(), dayKey: todayKey, lb, walletConfig, aggStats, rankMap, board, userMap };
  const meUser = uid ? (userMap.get(String(uid)) || null) : null;
  const uStr = uid ? String(uid) : "";
  const cur = getUserCurrency(meUser, walletConfig);
  return {
    ...board,
    currency: cur,
    me: uid ? {
      uid: uStr,
      name: meUser?.name || "User",
      balance: Number(meUser?.balance || 0),
      currency: cur,
      otps: aggStats[uStr] || 0,
      rank: rankMap.get(uStr) ?? null,
      tier: calculateUserLevel(lb, uid, ci.cycle_key),
    } : null,
  };
}
function calculateUserLevel(lb, uid, dateStr) {
  const st = lb.settings || {}, reqs = st.requirements || {}, days = Number(reqs.streak_days || 7);
  const base = /^\d{4}-\d{2}-\d{2}/.test(dateStr) ? new Date(dateStr.slice(0, 10) + "T00:00:00Z") : new Date();
  const counts = [];
  for (let i = 0; i < days; i++) counts.push(Number(lb.daily_stats?.[new Date(base.getTime() - i * 86400000).toISOString().slice(0, 10)]?.[String(uid)] || 0));
  if (counts.every((c) => c >= (reqs.diamond_min || 31))) return "diamond";
  if (counts.every((c) => c >= (reqs.gold_min || 10))) return "gold";
  if (counts.every((c) => c >= (reqs.silver_min || 5))) return "silver";
  return "none";
}
async function formatLeaderboardMessage(db, uid, tg = null) {
  const data = await getLeaderboardAppData(db, uid, tg);
  if (!data.enabled) return ["<blockquote>🏆 <b>TODAY OTP LEADERBOARD</b>\n\n⚠️ <i>Paused by Admin.</i></blockquote>", []];
  const ci = data.cycle, cur = data.currency || "BDT", wc = { usd_to_bdt_rate: data.usd_rate || USD_TO_BDT };
  const resetStr = `${String(ci.hours_left).padStart(2, "0")}h ${String(ci.mins_left).padStart(2, "0")}m`;
  const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
  const hasPool = (Number(data.bonus_pool || 0) > 0) || (Boolean(data.auto_pool_enabled) && Boolean(data.live_started) && Number(data.auto_pool_percent || 0) > 0);
  const liveRem = Math.max(0, Number(data.live_rem_sec || 0));
  const liveStr = `${String(Math.floor(liveRem / 3600)).padStart(2, "0")}h ${String(Math.floor((liveRem % 3600) / 60)).padStart(2, "0")}m`;
  const liveHint = (data.auto_pool_enabled && data.auto_pool_percent > 0 && !data.live_started)
    ? `\n⏰ <i>বোনাস লাইভ: <b>${escapeHtml(data.auto_live_time_12h || "5:00 PM")} BD</b> (${liveStr} বাকি)</i>`
    : "";
  const minReq = Number(data.min_otps_for_bonus || 0);
  const minRuleLine = minReq > 0 ? `\n🎯 <b>শর্ত:</b> মিনিমাম <b>${minReq} OTP</b> হলেই লিডারবোর্ডে উঠবে ও বোনাস পাবে` : "";
  const bonusHeader = hasPool
    ? `<blockquote>🎁 <b>TODAY BONUS POOL: ${fmtCurrency(data.bonus_pool, cur, wc, { code: true })}</b>\n<i>⏳ ${escapeHtml(data.counting_text || DEFAULT_LB_COUNTING_TEXT)}</i>${minRuleLine}\n\n`
      + data.rank_percents.map((pct, i) => `${medals[i]} <b>#${i + 1}:</b> ${fmtCurrency((data.bonus_pool * pct) / 100, cur, wc)} (${pct}%)`).join("\n")
      + `</blockquote>\n`
    : `<blockquote>🎁 <b>TODAY BONUS</b>\n📊 <i>${escapeHtml(data.pending_text || DEFAULT_LB_PENDING_TEXT)}</i>${liveHint}${minRuleLine}\n🏅 <i>Top 5 Split: ${data.rank_percents.join("% / ")}% (Auto credit 12:00 AM BD)</i></blockquote>\n`;
  const lines = [
    bonusHeader,
    `<blockquote>🏆 <b>TOP 10 OTP LEADERBOARD</b>\n⏳ <b>Resets In:</b> <code>${resetStr}</code> • <i>${ci.label}</i></blockquote>\n`,
  ];
  for (const row of data.top10) {
    const bTag = row.bonus > 0
      ? ` • 🎁 ${fmtCurrency(row.bonus, cur, wc)}`
      : (row.rank <= 5 && minReq > 0 && row.otps < minReq ? ` • 🔒 (${row.otps}/${minReq} OTP)` : "");
    lines.push(`${medals[row.rank - 1] || `#${row.rank}`} <b>#${row.rank} ${escapeHtml(row.name)}</b> — <b>${row.otps} OTPs</b>${bTag}`);
  }
  if (!data.top10.length) lines.push("<i>No OTP activity today yet.</i>");
  const myOtps = data.me?.otps || 0;
  const rankStr = data.me?.rank ? `#${data.me.rank}` : "Unranked";
  const myEligTxt = minReq > 0
    ? (myOtps >= minReq
      ? `\n✅ <i>বোনাসের জন্য উপযোগী (${myOtps}/${minReq}+ OTP)</i>`
      : `\n🔒 <i>বোনাস পেতে আরও <b>${minReq - myOtps}</b>টি OTP লাগবে (মিনিমাম ${minReq})</i>`)
    : "";
  lines.push(`\n<blockquote>👤 <b>YOUR STATS (${rankStr}):</b> <b>${myOtps} OTPs</b>${myEligTxt}\n<i>Tap "🏆 Leaderboard" below to view the live dashboard!</i></blockquote>`);
  return [premiumizeText(lines.join("\n")), []];
}
function leaderboardViewKb(appOrigin = "", plain = false, uid = "") {
  const raw = (typeof appOrigin === "string" && /^https:\/\//i.test(appOrigin)) ? appOrigin : (globalThis._appOrigin || "https://number-bot-10.pages.dev");
  const origin = raw.replace(/\/+$/, "");
  const uq = uid ? `?uid=${encodeURIComponent(String(uid))}&v=6` : "?v=6";
  if (plain) {
    return ikb([
      [{ text: "🏆 Leaderboard", web_app: { url: `${origin}/leaderboard-app${uq}` } }],
      [{ text: "🔄 Refresh", callback_data: "refresh_leaderboard" }],
    ]);
  }
  return ikb([
    [btn("🏆 Leaderboard", { web_app: { url: `${origin}/leaderboard-app${uq}` }, style: "success" })],
    [btn("🔄 Refresh", { callback_data: "refresh_leaderboard", icon_custom_emoji_id: CUSTOM_EMOJIS.refresh, style: "primary" })],
  ]);
}
function renderLeaderboardAppHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Today Leaderboard</title>
<script async src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:radial-gradient(circle at top,#172554 0%,#0b1120 45%,#050814 100%);color:#f1f5f9;min-height:100vh;padding:12px 12px 92px}
  .wrap{max-width:480px;margin:0 auto}
  .hdr{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .hdr-l{display:flex;align-items:center;gap:10px}
  .logo-box{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#f59e0b,#d97706);display:flex;align-items:center;justify-content:center;font-size:22px;box-shadow:0 4px 16px rgba(245,158,11,.35)}
  .title-row{display:flex;align-items:center;gap:7px}
  .title{font-size:17px;font-weight:700;color:#fff}
  .live-pill{background:rgba(239,68,68,.18);border:1px solid rgba(239,68,68,.45);color:#f87171;font-size:10px;font-weight:700;padding:2px 7px;border-radius:99px;letter-spacing:.4px}
  .sub{font-size:11px;color:#94a3b8;margin-top:2px}
  .hdr-r{display:flex;align-items:center;gap:6px;flex-shrink:0}
  .cur-btn{height:38px;padding:0 10px;border-radius:11px;background:rgba(30,41,59,.85);border:1px solid rgba(56,189,248,.35);color:#f8fafc;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:4px;white-space:nowrap}
  .ref-btn{width:38px;height:38px;border-radius:11px;background:rgba(30,41,59,.85);border:1px solid rgba(148,163,184,.2);color:#38bdf8;font-size:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}
  .me-card{background:linear-gradient(135deg,rgba(30,58,138,.45),rgba(15,23,42,.85));border:1px solid rgba(59,130,246,.35);border-radius:16px;padding:11px 13px;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .me-l{display:flex;align-items:center;gap:10px;min-width:0}
  .av{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;color:#fff;flex-shrink:0;background:linear-gradient(135deg,#3b82f6,#1d4ed8)}
  .me-name{font-size:14px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .me-sub{font-size:11px;color:#93c5fd;margin-top:2px}
  .bal-pill{background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.4);color:#34d399;font-weight:700;font-size:13px;padding:6px 11px;border-radius:99px;flex-shrink:0}
  .tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.15);padding:4px;border-radius:14px;margin-bottom:9px}
  .tab{padding:8px;border-radius:10px;border:0;background:transparent;color:#94a3b8;font-size:12.5px;font-weight:600;cursor:pointer}
  .tab.active{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;box-shadow:0 2px 10px rgba(37,99,235,.4)}
  .auto-note{background:linear-gradient(135deg,rgba(37,99,235,.16),rgba(14,165,233,.10));border:1px solid rgba(56,189,248,.28);border-radius:12px;padding:7px 12px;text-align:center;font-size:11.5px;font-weight:600;color:#bae6fd;line-height:1.45;margin-bottom:9px}
  .pool-bar{background:rgba(30,41,59,.75);border:1px solid rgba(245,158,11,.28);border-radius:14px;padding:9px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px}
  .pool-txt{font-size:12px;font-weight:700;color:#fbbf24;flex:1;min-width:0;line-height:1.35}
  .pool-pending{color:#fde68a;font-size:12.5px;font-weight:700;display:inline-flex;align-items:center;gap:6px}
  .pool-counting{color:#7dd3fc;font-size:10.5px;margin-top:3px;font-weight:600;display:flex;align-items:center;gap:5px}
  @keyframes pulseDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.38;transform:scale(.8)}}
  .pool-dot{width:8px;height:8px;border-radius:50%;background:#fbbf24;box-shadow:0 0 8px #fbbf24;flex-shrink:0;animation:pulseDot 1.4s ease-in-out infinite}
  .cd-wrap{display:flex;gap:4px;flex-shrink:0}
  .cd-box{background:rgba(15,23,42,.9);border:1px solid rgba(148,163,184,.2);border-radius:7px;padding:3px 6px;font-size:11px;font-weight:700;color:#e2e8f0}
  .podium{display:grid;grid-template-columns:1fr 1.12fr 1fr;gap:8px;align-items:end;margin-bottom:14px}
  .pod{background:rgba(15,23,42,.82);border:1px solid rgba(148,163,184,.18);border-radius:16px;padding:12px 7px;text-align:center;position:relative}
  .pod.p1{background:linear-gradient(180deg,rgba(245,158,11,.18),rgba(15,23,42,.92));border-color:rgba(245,158,11,.55);padding-top:16px;padding-bottom:14px;box-shadow:0 8px 26px rgba(245,158,11,.15)}
  .pod-crown{font-size:20px;line-height:1;margin-bottom:4px}
  .pod .av{width:46px;height:46px;margin:0 auto 7px;font-size:17px;border:2px solid rgba(255,255,255,.2)}
  .pod.p1 .av{width:54px;height:54px;border-color:#fbbf24;box-shadow:0 0 18px rgba(251,191,36,.35);background:linear-gradient(135deg,#0f172a,#334155)}
  .pod.p2 .av{background:linear-gradient(135deg,#4f46e5,#2563eb);border-color:#94a3b8}
  .pod.p3 .av{background:linear-gradient(135deg,#ea580c,#b45309);border-color:#fb923c}
  .rk-badge{display:inline-block;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:800;margin-bottom:5px}
  .p1 .rk-badge{background:#fbbf24;color:#0f172a}
  .p2 .rk-badge{background:#cbd5e1;color:#0f172a}
  .p3 .rk-badge{background:#fb923c;color:#0f172a}
  .pod-name{font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px}
  .pod-otp{font-size:11.5px;font-weight:700;color:#38bdf8;margin-bottom:2px}
  .pod-bonus{font-size:11.5px;font-weight:700;color:#34d399;margin-bottom:2px}
  .pod-bal{font-size:11px;color:#fbbf24;font-weight:600}
  .list{display:flex;flex-direction:column;gap:8px}
  .item{background:rgba(15,23,42,.8);border:1px solid rgba(148,163,184,.14);border-radius:14px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px}
  .item-l{display:flex;align-items:center;gap:10px;min-width:0}
  .rk-pill{width:34px;height:28px;border-radius:8px;background:rgba(30,41,59,.95);border:1px solid rgba(148,163,184,.18);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#cbd5e1;flex-shrink:0}
  .item-info{min-width:0}
  .item-name{font-size:13.5px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .item-tier{font-size:11px;color:#94a3b8;margin-top:2px}
  .item-r{text-align:right;flex-shrink:0}
  .item-otp{font-size:13px;font-weight:700;color:#38bdf8}
  .item-sub{font-size:11px;margin-top:2px;color:#fbbf24;font-weight:600}
  .item-sub .b-amt{color:#34d399}
  .rules-card{background:rgba(15,23,42,.85);border:1px solid rgba(148,163,184,.18);border-radius:16px;padding:14px;margin-bottom:12px}
  .rules-card h3{font-size:14px;color:#fbbf24;margin-bottom:10px}
  .rule-row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid rgba(148,163,184,.1);font-size:13px}
  .rule-row:last-child{border-bottom:0}
  .sticky-me{position:fixed;left:0;right:0;bottom:0;background:rgba(9,14,29,.96);backdrop-filter:blur(10px);border-top:1px solid rgba(59,130,246,.3);padding:10px 14px;z-index:20}
  .sticky-in{max-width:480px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px}
  .sticky-l{display:flex;align-items:center;gap:10px;min-width:0}
  .my-rk{text-align:center;min-width:34px}
  .my-rk b{display:block;font-size:15px;color:#fff}
  .my-rk span{font-size:9px;color:#94a3b8;letter-spacing:.5px}
  .sticky-r{display:flex;align-items:center;gap:10px;flex-shrink:0}
  .my-otp{text-align:right}
  .my-otp b{display:block;font-size:15px;color:#fff}
  .my-otp span{font-size:9px;color:#94a3b8}
  .gift-sq{width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,#f59e0b,#ea580c);display:flex;align-items:center;justify-content:center;font-size:19px}
  .empty{text-align:center;padding:32px 12px;color:#94a3b8;font-size:13px}
  .cur-modal{position:fixed;inset:0;background:rgba(2,6,23,.78);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:16px;z-index:50}
  .cur-modal.open{display:flex}
  .cur-box{width:100%;max-width:340px;background:linear-gradient(160deg,#0f172a,#1e293b);border:1px solid rgba(56,189,248,.35);border-radius:18px;padding:18px;box-shadow:0 16px 40px rgba(0,0,0,.6);text-align:center}
  .cur-box h4{font-size:15px;color:#fff;margin-bottom:6px}
  .cur-box p{font-size:12.5px;color:#cbd5e1;line-height:1.45;margin-bottom:14px}
  .cur-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .cur-cancel{padding:10px;border-radius:11px;border:1px solid rgba(148,163,184,.28);background:rgba(30,41,59,.9);color:#cbd5e1;font-size:13px;font-weight:600;cursor:pointer}
  .cur-ok{padding:10px;border-radius:11px;border:0;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-size:13px;font-weight:700;cursor:pointer}
</style>
</head>
<body>
<div class="wrap">
  <div class="hdr">
    <div class="hdr-l">
      <div class="logo-box">🏆</div>
      <div>
        <div class="title-row"><span class="title">Today Leaderboard</span><span class="live-pill">• LIVE</span></div>
        <div class="sub">Resets Daily 12:00 AM BD Time • Auto Payout</div>
      </div>
    </div>
    <div class="hdr-r">
      <button class="cur-btn" id="curBtn" onclick="toggleCur()">৳ BDT</button>
      <button class="ref-btn" onclick="loadBoard()">🔄</button>
    </div>
  </div>
  <div class="me-card">
    <div class="me-l">
      <div class="av" id="meAv">U</div>
      <div style="min-width:0">
        <div class="me-name" id="meName">Loading...</div>
        <div class="me-sub" id="meSub">Tier: Regular</div>
      </div>
    </div>
    <div class="bal-pill" id="meBal">৳0.00</div>
  </div>
  <div class="tabs">
    <button class="tab active" id="tabBoard" onclick="switchTab('board')">🏆 Today (Top 10)</button>
    <button class="tab" id="tabRules" onclick="switchTab('rules')">📜 Rules &amp; Split</button>
  </div>
  <div class="auto-note">✨ প্রতিদিনের ওটিপি রিসিভের পরিমাণের ওপর বোনাস অটোমেটিক নির্ধারণ হয়</div>
  <div class="pool-bar">
    <div class="pool-txt" id="poolTxt"><span class="pool-pending"><span class="pool-dot"></span>ওটিপি কাউন্ট হচ্ছে...</span></div>
    <div class="cd-wrap" id="cdBoxes"><span class="cd-box">00h</span><span class="cd-box">00m</span><span class="cd-box">00s</span></div>
  </div>
  <div id="viewBoard">
    <div class="podium" id="podium"></div>
    <div class="list" id="rankList"></div>
  </div>
  <div id="viewRules" style="display:none"></div>
</div>
<div class="sticky-me">
  <div class="sticky-in">
    <div class="sticky-l">
      <div class="my-rk"><b id="stRank">—</b><span>TODAY RANK</span></div>
      <div class="av" id="stAv">U</div>
      <div style="min-width:0">
        <div class="me-name" id="stName">User</div>
        <div class="me-sub" id="stHint">Get 1 OTP today to rank</div>
      </div>
    </div>
    <div class="sticky-r">
      <div class="my-otp"><b id="stOtp">0</b><span>TODAY OTP</span></div>
      <div class="gift-sq" onclick="switchTab('rules')">🎁</div>
    </div>
  </div>
</div>
<div class="cur-modal" id="curModal">
  <div class="cur-box">
    <h4>💱 কারেন্সি পরিবর্তন</h4>
    <p id="curModalTxt">কারেন্সি পরিবর্তন করতে চান?</p>
    <div class="cur-acts">
      <button class="cur-cancel" onclick="closeCurModal()">❌ Cancel</button>
      <button class="cur-ok" onclick="confirmCur()">✅ Confirm</button>
    </div>
  </div>
</div>
<script>
const tg = window.Telegram && window.Telegram.WebApp;
if (tg) { try { tg.ready(); tg.expand(); } catch(e){} }
window.addEventListener("load", () => { try { if (window.Telegram && window.Telegram.WebApp) { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } } catch(e){} });
const urlParams = new URLSearchParams(location.search);
const tgUid = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) ? String(tg.initDataUnsafe.user.id) : "";
let uid = tgUid || urlParams.get("uid") || "";
try { if (uid) localStorage.setItem("bot_uid", uid); else uid = localStorage.getItem("bot_uid") || ""; } catch(e){}
let weekEndTs = 0, cdTimer = null, currentTab = "board", curCode = "", usdRate = 128, lastBoardData = null;
function fmtMoney(bdt){
  const n = Number(bdt || 0);
  if (curCode === "USD") {
    const u = n / (usdRate > 0 ? usdRate : 128), a = Math.abs(u);
    return "$" + u.toFixed(a > 0 && a < 0.01 ? 4 : (a > 0 && a < 0.1 ? 3 : 2));
  }
  return "৳" + n.toFixed(2);
}
function updateCurBtn(){
  const b = document.getElementById("curBtn");
  if (!b) return;
  const dualOn = !(lastBoardData && lastBoardData.dual_currency_enabled === false);
  b.style.display = dualOn ? "flex" : "none";
  if (!dualOn) curCode = "BDT";
  b.textContent = curCode === "USD" ? "$ USD" : "৳ BDT";
}
function toggleCur(){
  if (lastBoardData && lastBoardData.dual_currency_enabled === false) return;
  const next = curCode === "USD" ? "BDT" : "USD";
  const label = next === "USD" ? "🇺🇸 US Dollar ($ USD)" : "🇧🇩 BD Taka (৳ BDT)";
  document.getElementById("curModalTxt").innerHTML = "আপনার ডিসপ্লে কারেন্সি <b>" + label + "</b>-এ পরিবর্তন করতে চান?<br><span style='color:#93c5fd;font-size:11.5px'>Rate: $1 USD = ৳" + usdRate.toFixed(2) + " BDT</span>";
  document.getElementById("curModal").classList.add("open");
}
function closeCurModal(){
  document.getElementById("curModal").classList.remove("open");
}
function confirmCur(){
  curCode = curCode === "USD" ? "BDT" : "USD";
  updateCurBtn();
  closeCurModal();
  if (lastBoardData) renderBoard(lastBoardData);
}
const tierLabels = { diamond: "💎 Diamond", gold: "🥇 Gold", silver: "🥈 Silver", none: "🎖 Regular" };
const avColors = ["#2563eb","#7c3aed","#db2777","#059669","#d97706","#0891b2","#4f46e5"];
function esc(s){return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
function ini(n){return (String(n||"U").trim()[0]||"U").toUpperCase();}
function col(n){let h=0;for(let i=0;i<String(n).length;i++)h=(h*31+String(n).charCodeAt(i))%avColors.length;return avColors[h];}
function switchTab(t){
  currentTab = t;
  document.getElementById("tabBoard").classList.toggle("active", t==="board");
  document.getElementById("tabRules").classList.toggle("active", t==="rules");
  document.getElementById("viewBoard").style.display = t==="board" ? "" : "none";
  document.getElementById("viewRules").style.display = t==="rules" ? "" : "none";
}
let liveReloadDone = false;
function tickCd(){
  const d = lastBoardData;
  const isWaitingLive = d && Number(d.bonus_pool || 0) <= 0 && d.auto_pool_enabled && !d.live_started && Number(d.live_ts || 0) > 0;
  const targetTs = isWaitingLive ? Number(d.live_ts) : weekEndTs;
  if (!targetTs) return;
  const rem = Math.max(0, targetTs - Math.floor(Date.now()/1000));
  const h = Math.floor(rem/3600), m = Math.floor((rem%3600)/60), s = rem%60;
  document.getElementById("cdBoxes").innerHTML =
    '<span class="cd-box">'+String(h).padStart(2,"0")+'h</span><span class="cd-box">'+String(m).padStart(2,"0")+'m</span><span class="cd-box">'+String(s).padStart(2,"0")+'s</span>';
  if (isWaitingLive && rem <= 0 && !liveReloadDone) {
    liveReloadDone = true;
    setTimeout(loadBoard, 600);
  }
}
async function loadBoard(){
  try{
    const res = await fetch("/api/leaderboard?uid=" + encodeURIComponent(uid) + "&t=" + Date.now(), { cache: "no-store" });
    const data = await res.json();
    if (!data.ok) return;
    lastBoardData = data;
    usdRate = Number(data.usd_rate || 128);
    if (data.dual_currency_enabled === false) curCode = "BDT";
    else if (!curCode) curCode = data.currency || "BDT";
    updateCurBtn();
    renderBoard(data);
  }catch(e){}
}
function renderBoard(data){
    const pool = Number(data.bonus_pool || 0);
    const showLivePool = (pool > 0) || (Boolean(data.auto_pool_enabled) && Boolean(data.live_started) && Number(data.auto_pool_percent || 0) > 0);
    const rawPending = String(data.pending_text || "").trim();
    const pendingMsg = (!rawPending || rawPending === "আজকের বোনাস OTP সাপ্লাইয়ের ওপর নির্ভর করবে") ? "ওটিপি কাউন্ট হচ্ছে..." : rawPending;
    const countingMsg = String(data.counting_text || "").trim() || "বোনাস যোগ হবে রাত ১২ টা পর্যন্ত";
    const poolEl = document.getElementById("poolTxt");
    if (showLivePool) {
      poolEl.innerHTML = '🏆 TODAY BONUS: <span style="color:#fff">' + fmtMoney(pool) + ' ' + curCode + '</span>'
        + '<div class="pool-counting"><span class="pool-dot" style="background:#34d399;box-shadow:0 0 8px #34d399;width:6px;height:6px"></span>' + esc(countingMsg) + '</div>';
    } else {
      const liveHintHtml = (data.auto_pool_enabled && !data.live_started && data.auto_live_time_12h)
        ? '<div class="pool-counting" style="color:#cbd5e1">⏰ বোনাস লাইভ: <b>' + esc(data.auto_live_time_12h) + ' BD</b></div>'
        : '';
      poolEl.innerHTML = '<span class="pool-pending"><span class="pool-dot"></span>' + esc(pendingMsg) + '</span>' + liveHintHtml;
    }
    weekEndTs = data.cycle ? data.cycle.week_end_ts : 0;
    tickCd();
    if (!cdTimer) cdTimer = setInterval(tickCd, 1000);
    const minReq = Number(data.min_otps_for_bonus || 0);
    if (data.me){
      document.getElementById("meAv").textContent = ini(data.me.name);
      document.getElementById("meName").textContent = data.me.name;
      document.getElementById("meSub").textContent = "Tier: " + (tierLabels[data.me.tier]||"Regular").replace(/^[^ ]+ /,"") + " • ID: " + data.me.uid;
      document.getElementById("meBal").textContent = fmtMoney(data.me.balance||0);
      document.getElementById("stAv").textContent = ini(data.me.name);
      document.getElementById("stName").textContent = data.me.name;
      document.getElementById("stRank").textContent = data.me.rank ? ("#"+data.me.rank) : "—";
      document.getElementById("stOtp").textContent = data.me.otps || 0;
      const myOtpVal = Number(data.me.otps || 0);
      const myNeed = minReq > 0 ? Math.max(0, minReq - myOtpVal) : 0;
      document.getElementById("stHint").textContent = data.me.rank
        ? (minReq > 0
          ? (myOtpVal >= minReq
            ? ("Rank #"+data.me.rank+" • "+myOtpVal+" OTP • ✅ Bonus Eligible")
            : ("Rank #"+data.me.rank+" • 🔒 Need "+myNeed+" more for bonus ("+myOtpVal+"/"+minReq+")"))
          : ("Rank #"+data.me.rank+" • "+myOtpVal+" OTP"))
        : (minReq > 0 ? ("Today: "+myOtpVal+"/"+minReq+" OTP • 🔒 Need "+myNeed+" more for bonus") : "0 OTP today • Get 1 OTP to join");
    }
    const top10 = data.top10 || [];
    const podEl = document.getElementById("podium");
    const listEl = document.getElementById("rankList");
    if (!top10.length){
      podEl.innerHTML = "";
      listEl.innerHTML = '<div class="empty">No OTP activity today yet.</div>';
    } else {
      const order = [top10[1]||null, top10[0]||null, top10[2]||null];
      const cls = ["p2","p1","p3"];
      const crowns = ["🥈","👑","🥉"];
      podEl.innerHTML = order.map((u, idx) => {
        if (!u) return '<div class="pod '+cls[idx]+'" style="opacity:.35"><div class="pod-crown">'+crowns[idx]+'</div><div class="av">—</div><div class="rk-badge">#'+(idx===1?1:(idx===0?2:3))+'</div><div class="pod-name">Empty</div><div class="pod-otp">⚡ 0 OTP</div></div>';
        const lockNote = (u.bonus<=0 && minReq>0 && u.otps<minReq) ? '<div class="pod-bonus" style="background:rgba(245,158,11,.16);color:#fcd34d;border-color:rgba(245,158,11,.3)">🔒 '+u.otps+'/'+minReq+'</div>' : '';
        return '<div class="pod '+cls[idx]+'">'
          +'<div class="pod-crown">'+crowns[idx]+'</div>'
          +'<div class="av">'+esc(ini(u.name))+'</div>'
          +'<div class="rk-badge">#'+u.rank+'</div>'
          +'<div class="pod-name">'+esc(u.name)+'</div>'
          +'<div class="pod-otp">⚡ '+u.otps+' OTP</div>'
          +(u.bonus>0 ? '<div class="pod-bonus">🎁 '+fmtMoney(u.bonus)+'</div>' : lockNote)
          +'<div class="pod-bal">💰 '+fmtMoney(u.balance)+'</div>'
          +'</div>';
      }).join("");
      const rest = top10.slice(3);
      listEl.innerHTML = rest.map((u) => {
        const bonusTxt = u.bonus > 0
          ? '<span class="b-amt">🎁 '+fmtMoney(u.bonus)+'</span> • '
          : ((u.rank <= 5 && minReq > 0 && u.otps < minReq) ? '<span style="color:#fbbf24">🔒 Need '+minReq+'+ OTP</span> • ' : '');
        return '<div class="item">'
          +'<div class="item-l"><div class="rk-pill">#'+u.rank+'</div><div class="av" style="background:'+col(u.name)+'">'+esc(ini(u.name))+'</div>'
          +'<div class="item-info"><div class="item-name">'+esc(u.name)+'</div><div class="item-tier">'+(tierLabels[u.tier]||"Regular")+'</div></div></div>'
          +'<div class="item-r"><div class="item-otp">'+u.otps+' OTP</div><div class="item-sub">'+bonusTxt+'💰 '+fmtMoney(u.balance)+'</div></div>'
          +'</div>';
      }).join("");
    }
    const pcts = data.rank_percents || [40,30,20,6,4];
    const reqs = data.requirements || {};
    const minEligBox = minReq > 0
      ? '<div style="background:rgba(239,68,68,.12);border:1px solid rgba(248,113,113,.35);border-radius:10px;padding:10px;color:#fecaca;font-size:12.5px;margin-bottom:8px;line-height:1.45">🎯 <b>লিডারবোর্ডে ওঠার ও বোনাসের শর্ত:</b><br>লিডারবোর্ডে নাম উঠতে এবং বোনাস পেতে হলে প্রতিদিন মিনিমাম <b>'+minReq+'টি OTP</b> নিয়ে আসতে হবে। '+minReq+'টির কম OTP থাকলে লিডারবোর্ডে উঠবে না ও বোনাস পাবেন না।</div>'
      : '';
    const rulesHeader = showLivePool
      ? '<h3>🏆 Today Top 5 Bonus Split (Pool: '+fmtMoney(pool)+' '+curCode+')</h3>' + minEligBox
      : '<h3>🏆 আজকের বোনাস</h3><div style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);border-radius:10px;padding:10px;color:#fde68a;font-size:12.5px;margin-bottom:8px">📊 ' + esc(pendingMsg) + '</div>' + minEligBox;
    document.getElementById("viewRules").innerHTML =
      '<div class="rules-card">' + rulesHeader
      + pcts.map((p, i) => '<div class="rule-row"><span>Rank #'+(i+1)+' ('+p+'%)</span><b style="color:#34d399">'+(showLivePool ? (fmtMoney((pool*p)/100)+' '+curCode) : (p+'% of Today Pool'))+'</b></div>').join("")
      + '<div class="rule-row"><span>Ranks #6 - #10</span><span style="color:#94a3b8">Displayed on Board</span></div></div>'
      + '<div class="rules-card"><h3>⏰ Auto Payout &amp; Eligibility Rules</h3>'
      + '<div class="rule-row"><span>🎯 Min OTP to Rank &amp; Bonus</span><b style="color:#fbbf24">'+(minReq > 0 ? (minReq+'+ OTPs / day') : 'No Minimum')+'</b></div>'
      + '<div class="rule-row"><span>Exchange Rate</span><b style="color:#38bdf8">$1 USD = ৳'+usdRate.toFixed(2)+' BDT</b></div>'
      + '<div class="rule-row"><span>Auto Wallet Credit</span><b style="color:#34d399">Daily 12:00 AM BD Time</b></div>'
      + '<div class="rule-row"><span>💎 Diamond</span><b>'+(reqs.diamond_min||31)+'+ OTPs/day</b></div>'
      + '<div class="rule-row"><span>🥇 Gold</span><b>'+(reqs.gold_min||10)+'+ OTPs/day</b></div>'
      + '<div class="rule-row"><span>🥈 Silver</span><b>'+(reqs.silver_min||5)+'+ OTPs/day</b></div></div>';
}
loadBoard();
setInterval(() => { if (!document.hidden) loadBoard(); }, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadBoard(); });
</script>
</body>
</html>`;
}

async function getTrafficStats(db, walletConfig) {
  const mins = Number(walletConfig.live_traffic_minutes || 60);
  const [evRes, summary] = await Promise.all([
    db.d1.prepare("SELECT country, service, COUNT(*) as cnt FROM otp_events WHERE inbox = 1 AND ts >= ? GROUP BY country, service").bind(nowTs() - mins * 60).all().catch(() => ({ results: [] })),
    db.getAllNumbersSummary(false),
  ]);
  const stockedPairs = new Set();
  for (const [sName, cmap] of Object.entries(summary || {})) {
    const ns = normalizeServiceName(sName);
    for (const [ck, cnt] of Object.entries(cmap || {})) {
      if (Number(cnt || 0) > 0 && !isServiceCountryHidden(walletConfig, ns, ck)) {
        const baseCk = (splitCountryProvider(ck)[0] || ck).replace(/^\+/, "");
        stockedPairs.add(`${baseCk}|${ns}`);
      }
    }
  }
  const cCnt = {}, sCnt = {};
  for (const ev of evRes?.results || []) {
    const c = String(ev.country || "unknown"), s = normalizeServiceName(ev.service || "Unknown"), n = Number(ev.cnt || 0);
    if (n <= 0 || isServiceCountryHidden(walletConfig, s, c)) continue;
    const baseC = (splitCountryProvider(c)[0] || c).replace(/^\+/, "");
    if (!stockedPairs.has(`${baseC}|${s}`)) continue;
    cCnt[c] = (cCnt[c] || 0) + n; sCnt[s] = (sCnt[s] || 0) + n;
  }
  const total = Object.values(cCnt).reduce((a, b) => a + b, 0);
  if (!total) return `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.live_system, "🟢")} Live Traffic Stats (${mins}m)</b>\n<i>No OTP activity currently.</i></blockquote>`;
  const lines = [`<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.live_system, "🟢")} Live Traffic Stats (${mins}m)</b>\n`, "<b>🌍 By Country:</b>"];
  for (const [c, cnt] of Object.entries(cCnt).sort((a, b) => b[1] - a[1]).slice(0, 5)) lines.push(`  ${getCountryFlagEmoji(c)} ${getCountryDisplayName(c)}: <b>${((cnt / total) * 100).toFixed(1)}%</b>`);
  lines.push("\n<b>📱 By Service:</b>");
  for (const [s, cnt] of Object.entries(sCnt).sort((a, b) => b[1] - a[1]).slice(0, 5)) lines.push(`  ${getPlatformEmojiHtml(s)} ${s}: <b>${((cnt / total) * 100).toFixed(1)}%</b>`);
  lines.push("</blockquote>");
  return lines.join("\n");
}

function formatBdClock(ts) {
  if (!ts) return "—";
  const d = new Date((Number(ts) + 6 * 3600) * 1000);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function getOtpLogDayStartMins(walletConfig) {
  const m = Number(walletConfig?.otp_log_day_start_mins ?? 0);
  return Number.isFinite(m) && m >= 0 && m < 1440 ? Math.floor(m) : 0;
}

function formatBdMinutesLabel(startMins) {
  const total = ((Math.floor(Number(startMins || 0)) % 1440) + 1440) % 1440;
  let h = Math.floor(total / 60);
  const m = String(total % 60).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap} BD`;
}

function computeOtpLogDayStartUtc(nowSec, startMins) {
  const offsetSec = (((Math.floor(Number(startMins || 0)) % 1440) + 1440) % 1440) * 60;
  const shifted = new Date((nowSec + 6 * 3600 - offsetSec) * 1000);
  return Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 1000) - 6 * 3600 + offsetSec;
}

function parseBdClockInput(raw) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(String(raw || "").replace(/\./g, ""));
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] != null ? parseInt(m[2], 10) : 0;
  const ap = m[3] ? m[3].toLowerCase() : "";
  if (min < 0 || min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === "am") h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return h * 60 + min;
}

async function buildOtpMissedLogView(db, walletConfig) {
  const startMins = getOtpLogDayStartMins(walletConfig);
  const dayStartUtc = computeOtpLogDayStartUtc(nowTs(), startMins);
  const startLabel = formatBdMinutesLabel(startMins);
  const [cntRow, missRows, activeSet, arch, lb] = await Promise.all([
    db.d1.prepare("SELECT SUM(CASE WHEN ts >= ? AND inbox = 1 THEN 1 ELSE 0 END) as sent_today, SUM(CASE WHEN ts >= ? AND inbox = 0 THEN 1 ELSE 0 END) as miss_today, SUM(CASE WHEN inbox = 1 THEN 1 ELSE 0 END) as sent_all, SUM(CASE WHEN inbox = 0 THEN 1 ELSE 0 END) as miss_all FROM otp_events").bind(dayStartUtc, dayStartUtc).first(),
    db.d1.prepare("SELECT ts, service, number, code, user_id, lang FROM otp_events WHERE inbox = 0 AND ts >= ? ORDER BY ts DESC LIMIT 15").bind(dayStartUtc).all(),
    db.getActiveSoldLast4Set(nowTs(), true),
    db.getKV("otp_lifetime_archived", { sent: 0, miss: 0 }),
    db.getLeaderboard(),
  ]);
  let lbSentAll = 0;
  for (const dMap of Object.values(lb?.daily_stats || {})) {
    for (const c of Object.values(dMap || {})) lbSentAll += Number(c || 0);
  }
  const sentToday = Number(cntRow?.sent_today || 0);
  const missToday = Number(cntRow?.miss_today || 0);
  const sentLifetime = Math.max(Number(arch?.sent || 0) + Number(cntRow?.sent_all || 0), lbSentAll);
  const missLifetime = Number(arch?.miss || 0) + Number(cntRow?.miss_all || 0);
  const mList = missRows?.results || [];
  const missUids = [...new Set(mList.map((r) => String(r.user_id || "")).filter((id) => id && id !== "No User"))];
  const missUMap = missUids.length ? await db.getUsersBatch(missUids) : new Map();
  const formatMissReason = (tag) => {
    const t = String(tag || "");
    if (t.startsWith("svc:")) return `🔀 Svc Mismatch (held ${escapeHtml(t.slice(4))})`;
    if (t.startsWith("exp:")) return `⏰ Expired (${escapeHtml(t.slice(4))})`;
    if (t === "ext") return "🌐 Outside Bot";
    return "❓ Unmatched";
  };
  const lines = mList.map((r, i) => {
    const uStr = String(r.user_id || "");
    const uObj = uStr && uStr !== "No User" ? missUMap.get(uStr) : null;
    const who = uStr && uStr !== "No User"
      ? (uObj?.username ? `@${escapeHtml(uObj.username)}` : `${escapeHtml(uObj?.name || "User")} (<code>${escapeHtml(uStr)}</code>)`)
      : "<i>No Bot User</i>";
    const why = formatMissReason(r.lang);
    return `${i + 1}. <code>${escapeHtml(r.number)}</code> • <b>${escapeHtml(r.service || "?")}</b> • <code>${escapeHtml(r.code || "N/A")}</code> (${formatBdClock(r.ts)})\n   👤 ${who} • <i>${why}</i>`;
  });
  const text = `📊 <b>OTP Sent vs Missed Log</b>\n\n`
    + `📅 <b>Today (শুরু: ${escapeHtml(startLabel)} → এখন):</b>\n`
    + `• ✅ <b>Today Delivered:</b> <b>${sentToday}</b>\n`
    + `• ⚠️ <b>Today Missed (Unmatched):</b> <b>${missToday}</b>\n\n`
    + `🌐 <b>Lifetime (সর্বমোট):</b>\n`
    + `• ✅ <b>Lifetime Delivered:</b> <b>${sentLifetime}</b>\n`
    + `• ⚠️ <b>Lifetime Missed:</b> <b>${missLifetime}</b>\n\n`
    + `📱 <b>Active Unexpired Numbers Now:</b> <b>${activeSet.size}</b>\n\n`
    + (lines.length ? `👇 <b>আজকের শেষ ${lines.length}টি মিস হওয়া/আনম্যাচড OTP:</b>\n${lines.join("\n")}\n\n<i>নোট: নাম্বার হোল্ড টাইম শেষ হওয়ার পর এলে, সার্ভিস না মিললে, অথবা বটের বাইরে ওই নাম্বারে ওটিপি এলে এখানে দেখায়।</i>` : `✅ <i>${escapeHtml(startLabel)}-এর পর এখন পর্যন্ত কোনো মিস হওয়া OTP পাওয়া যায়নি।</i>`);
  const kb = ikb([
    [btn("🔄 Poll APIs Now", { callback_data: "adm_otp_api_poll", style: "success" }), btn("♻️ Re-Poll Recent", { callback_data: "adm_otp_repoll", style: "primary" })],
    [btn(`⏰ Day Start: ${startLabel}`, { callback_data: "adm_otp_log_time", style: "primary" })],
    [btn("🔙 Back", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
  ]);
  return { text, kb };
}

function trafficViewKb(appOrigin = "", plain = false, uid = "") {
  const raw = (typeof appOrigin === "string" && /^https:\/\//i.test(appOrigin)) ? appOrigin : (globalThis._appOrigin || "https://number-bot-10.pages.dev");
  const origin = raw.replace(/\/+$/, "");
  const uq = uid ? `?uid=${encodeURIComponent(String(uid))}&v=6` : "?v=6";
  if (plain) {
    return ikb([
      [{ text: "📊 Live Traffic", web_app: { url: `${origin}/traffic-app${uq}` } }],
      [{ text: "🔄 Refresh Traffic", callback_data: "refresh_traffic" }],
    ]);
  }
  return ikb([
    [btn("📊 Live Traffic", { web_app: { url: `${origin}/traffic-app${uq}` }, style: "success" })],
    [btn("🔄 Refresh Traffic", { callback_data: "refresh_traffic", icon_custom_emoji_id: CUSTOM_EMOJIS.refresh, style: "primary" })],
  ]);
}

function getTrafficSpeedConfig(walletConfig = {}) {
  const windowMins = Math.max(1, Math.min(1440, Math.round(Number(walletConfig?.live_traffic_window ?? 60))));
  const fastMin = Math.max(2, Math.round(Number(walletConfig?.live_traffic_fast ?? 6)));
  const medMin = Math.max(1, Math.min(fastMin - 1, Math.round(Number(walletConfig?.live_traffic_med ?? 3))));
  return { windowMins, fastMin, medMin };
}
function formatBdDayTag(ts, todayStartUtc) {
  const n = Number(ts || 0);
  if (!n) return "Past";
  if (n >= todayStartUtc) return "Today";
  if (n >= (todayStartUtc - 86400)) return "Yesterday";
  const d = new Date((n + 6 * 3600) * 1000);
  const mos = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${mos[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
async function getTrafficAppData(db, walletConfig, platforms, ctx = null) {
  const now = nowTs();
  const bdDate = new Date((now + 6 * 3600) * 1000);
  const todayStartBdMs = Date.UTC(bdDate.getUTCFullYear(), bdDate.getUTCMonth(), bdDate.getUTCDate());
  const todayStartUtc = Math.floor(todayStartBdMs / 1000) - 6 * 3600;
  const historyStartUtc = todayStartUtc - 86400; // Today + Yesterday
  const { windowMins, fastMin, medMin } = getTrafficSpeedConfig(walletConfig);
  const winSec = windowMins * 60;
  const liveCutoff = now - winSec;
  const liveSpanStart = now - winSec;
  const todaySpan = Math.max(3600, now - todayStartUtc);
  const histSpan = Math.max(3600, now - historyStartUtc);
  const pastScanCutoff = now - 30 * 86400;

  const nowMs = Date.now();
  let pastData = (globalThis._trafficPastCache && (nowMs - globalThis._trafficPastCache.ts < 1800000)) ? globalThis._trafficPastCache : null;
  if (!pastData) {
    const kvPast = await db.getKV("traffic_past_summary", null);
    if (kvPast && typeof kvPast === "object" && kvPast.ts && (nowMs - kvPast.ts < 1800000)) {
      pastData = kvPast;
      globalThis._trafficPastCache = kvPast;
    }
  }
  const needPast = !pastData;
  const [evRes, pastQueriesRes, stockHist, summary] = await Promise.all([
    db.d1.prepare("SELECT id, ts, country, service, number FROM otp_events WHERE inbox = 1 AND ts >= ? ORDER BY ts DESC LIMIT 600").bind(historyStartUtc).all().catch(() => ({ results: [] })),
    needPast ? Promise.all([
      db.d1.prepare("SELECT country, service, COUNT(*) as cnt, MIN(ts) as first_ts, MAX(ts) as latest_ts FROM otp_events WHERE inbox = 1 AND ts >= ? GROUP BY country, service").bind(pastScanCutoff).all().catch(() => ({ results: [] })),
      db.d1.prepare("SELECT country, service, COUNT(*) as cnt, MIN(ts) as first_ts, MAX(ts) as latest_ts FROM sold WHERE ts >= ? GROUP BY country, service").bind(pastScanCutoff).all().catch(() => ({ results: [] })),
    ]) : Promise.resolve(null),
    db.getTrafficHistory().catch(() => ({})),
    db.getAllNumbersSummary(false).catch(() => ({})),
  ]);
  const events = evRes?.results || [];
  let recentRows = events;
  if (!recentRows.length) {
    const recRes = await db.d1.prepare("SELECT id, ts, country, service, number FROM otp_events WHERE inbox = 1 ORDER BY id DESC LIMIT 10").all().catch(() => ({ results: [] }));
    recentRows = recRes?.results || [];
  }
  if (needPast && pastQueriesRes) {
    pastData = { ts: nowMs, allEv: pastQueriesRes[0]?.results || [], sold: pastQueriesRes[1]?.results || [] };
    globalThis._trafficPastCache = pastData;
    const kvSaveP = db.setKV("traffic_past_summary", pastData).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(kvSaveP); else await kvSaveP;
  }
  const allEvRes = { results: pastData?.allEv || [] };
  const soldRes = { results: pastData?.sold || [] };
  const lastRow = recentRows.find((ev) => {
    const cRaw = String(ev.country || "unknown");
    const svc = normalizeServiceName(ev.service || "Unknown");
    return !isServiceCountryHidden(walletConfig, svc, cRaw);
  }) || null;
  const groups = new Map();
  const pastGroups = new Map();
  const svcSet = new Set();
  const pastSvcSet = new Set();
  const normSummary = {};
  const normSvcCanon = new Map();
  for (const [sName, cmap] of Object.entries(summary || {})) {
    const ns = normalizeServiceName(sName);
    const canon = normSvcCanon.get(ns.toLowerCase()) || ns;
    normSvcCanon.set(ns.toLowerCase(), canon);
    if (!normSummary[canon]) normSummary[canon] = {};
    let total = 0;
    for (const [c, cnt] of Object.entries(cmap || {})) {
      const nCnt = Number(cnt || 0);
      if (nCnt > 0 && !isServiceCountryHidden(walletConfig, canon, c) && !isServiceCountryHidden(walletConfig, sName, c)) {
        normSummary[canon][c] = (normSummary[canon][c] || 0) + nCnt;
        total += nCnt;
      }
    }
    if (total > 0) svcSet.add(canon);
  }
  const resolveCanonSvc = (raw) => {
    const ns = normalizeServiceName(raw || "Unknown");
    return normSvcCanon.get(ns.toLowerCase()) || ns;
  };
  const normBase = (v) => (splitCountryProvider(v)[0] || String(v || "")).replace(/^\+/, "").trim();
  const normVariantKey = (v) => {
    const [base, prov] = splitCountryProvider(v);
    return makeCountryProviderKey(String(base || "").replace(/^\+/, "").trim(), prov);
  };
  const hasStockFor = (variantOrBase, svc) => {
    const sMap = normSummary[svc] || {};
    const vNorm = normVariantKey(variantOrBase);
    const hasProv = Boolean(splitCountryProvider(vNorm)[1]);
    return Object.entries(sMap).some(([k, cnt]) => {
      if (Number(cnt || 0) <= 0) return false;
      return hasProv ? normVariantKey(k) === vNorm : normBase(k) === normBase(vNorm);
    });
  };
  const ensurePastRow = (countryKey, svc) => {
    const vKey = normVariantKey(countryKey);
    const baseC = normBase(vKey);
    let prow = pastGroups.get(`${vKey}|${svc}`);
    if (!prow) {
      prow = {
        country: vKey,
        dial: baseC,
        iso: resolveCountryIso(vKey),
        flag: getCountryFlagUnicode(vKey),
        name: getCountryDisplayName(vKey),
        service: svc,
        count: 0,
        sold_count: 0,
        added_count: 0,
        first_ts: 0,
        latest_ts: 0,
        has_stock: false,
        today_buckets: new Array(12).fill(0),
      };
      pastGroups.set(`${vKey}|${svc}`, prow);
      pastSvcSet.add(svc);
    }
    return prow;
  };
  let latestEv = null;

  for (const ev of events) {
    const cRaw = String(ev.country || "unknown");
    const svc = resolveCanonSvc(ev.service);
    if (isServiceCountryHidden(walletConfig, svc, cRaw)) continue;
    const ts = Number(ev.ts || 0);
    if (!latestEv || ts >= Number(latestEv.ts || 0)) latestEv = ev;
    let vKey = normVariantKey(cRaw);
    const [, evProv] = splitCountryProvider(vKey);
    const baseCountry = normBase(vKey);

    let stockKey = "", hasStock = false;
    const sMap = normSummary[svc] || {};
    if (Number(sMap[cRaw] || 0) > 0) {
      stockKey = cRaw; hasStock = true;
    } else {
      const exactVar = Object.entries(sMap).find(([k, cnt]) => Number(cnt || 0) > 0 && normVariantKey(k) === vKey);
      if (exactVar) {
        stockKey = exactVar[0]; hasStock = true;
      } else if (!evProv) {
        const baseMatches = Object.entries(sMap).filter(([k, cnt]) => Number(cnt || 0) > 0 && normBase(k) === baseCountry);
        if (baseMatches.length === 1) {
          stockKey = baseMatches[0][0];
          vKey = normVariantKey(stockKey);
          hasStock = true;
        }
      }
    }

    if (hasStock) {
      if (ts < todayStartUtc) continue;
      const gKey = `${vKey}|${svc}`;
      let row = groups.get(gKey);
      if (!row) {
        const totalStk = Object.entries(sMap).filter(([k]) => normVariantKey(k) === vKey).reduce((a, [, v]) => a + Number(v || 0), 0);
        row = {
          country: stockKey,
          dial: baseCountry,
          iso: resolveCountryIso(vKey),
          flag: getCountryFlagUnicode(vKey),
          name: getCountryDisplayName(vKey),
          service: svc,
          stock_count: totalStk,
          count: 0,
          live_count: 0,
          first_ts: ts,
          live_first_ts: ts >= liveCutoff ? ts : 0,
          latest_ts: ts,
          has_stock: true,
          live_buckets: new Array(12).fill(0),
          today_buckets: new Array(12).fill(0),
        };
        groups.set(gKey, row);
      }
      row.count++;
      if (ts >= liveCutoff) {
        row.live_count++;
        if (!row.live_first_ts || ts < row.live_first_ts) row.live_first_ts = ts;
      }
      if (ts >= liveSpanStart) {
        const lb = Math.min(11, Math.max(0, Math.floor(((ts - liveSpanStart) / winSec) * 12)));
        row.live_buckets[lb]++;
      }
      const tb = Math.min(11, Math.max(0, Math.floor(((ts - todayStartUtc) / todaySpan) * 12)));
      row.today_buckets[tb]++;
      if (ts < row.first_ts) row.first_ts = ts;
      if (ts > row.latest_ts) row.latest_ts = ts;
    } else {
      const prow = ensurePastRow(vKey, svc);
      prow.count++;
      const pb = Math.min(11, Math.max(0, Math.floor(((ts - historyStartUtc) / histSpan) * 12)));
      prow.today_buckets[pb]++;
      if (!prow.first_ts || ts < prow.first_ts) prow.first_ts = ts;
      if (ts > prow.latest_ts) prow.latest_ts = ts;
    }
  }

  for (const r of (allEvRes?.results || [])) {
    const cRaw = String(r.country || "unknown");
    const svc = resolveCanonSvc(r.service);
    if (!cRaw || cRaw === "unknown" || isServiceCountryHidden(walletConfig, svc, cRaw)) continue;
    const vKey = normVariantKey(cRaw);
    if (hasStockFor(vKey, svc)) continue;
    const prow = ensurePastRow(vKey, svc);
    prow.count = Math.max(prow.count, Number(r.cnt || 0));
    const fts = Number(r.first_ts || 0), lts = Number(r.latest_ts || 0);
    if (fts && (!prow.first_ts || fts < prow.first_ts)) prow.first_ts = fts;
    if (lts > prow.latest_ts) prow.latest_ts = lts;
  }

  for (const r of (soldRes?.results || [])) {
    const cRaw = String(r.country || "");
    const svc = resolveCanonSvc(r.service);
    if (!cRaw || isServiceCountryHidden(walletConfig, svc, cRaw)) continue;
    const vKey = normVariantKey(cRaw);
    if (hasStockFor(vKey, svc)) continue;
    const prow = ensurePastRow(vKey, svc);
    prow.sold_count += Number(r.cnt || 0);
    const fts = Number(r.first_ts || 0), lts = Number(r.latest_ts || 0);
    if (fts && (!prow.first_ts || fts < prow.first_ts)) prow.first_ts = fts;
    if (lts > prow.latest_ts) prow.latest_ts = lts;
  }

  for (const item of Object.values(stockHist || {})) {
    if (!item || !item.country || !item.service) continue;
    const svc = normalizeServiceName(item.service);
    const vKey = normVariantKey(item.country);
    if (isServiceCountryHidden(walletConfig, svc, vKey)) continue;
    if (hasStockFor(vKey, svc)) continue;
    const prow = ensurePastRow(vKey, svc);
    prow.added_count = Math.max(prow.added_count, Number(item.added_count || 0));
    const fts = Number(item.first_ts || 0), lts = Number(item.latest_ts || 0);
    if (fts && (!prow.first_ts || fts < prow.first_ts)) prow.first_ts = fts;
    if (lts > prow.latest_ts) prow.latest_ts = lts;
  }

  for (const [svc, cMap] of Object.entries(normSummary)) {
    const byVariant = new Map();
    for (const [cRaw, cnt] of Object.entries(cMap)) {
      if (Number(cnt || 0) <= 0) continue;
      const vKey = normVariantKey(cRaw);
      const cur = byVariant.get(vKey) || { stockKey: cRaw, total: 0 };
      cur.total += Number(cnt || 0);
      byVariant.set(vKey, cur);
    }
    for (const [vKey, info] of byVariant.entries()) {
      const gKey = `${vKey}|${svc}`;
      if (!groups.has(gKey)) {
        const baseC = normBase(vKey);
        groups.set(gKey, {
          country: info.stockKey,
          dial: baseC,
          iso: resolveCountryIso(vKey),
          flag: getCountryFlagUnicode(vKey),
          name: getCountryDisplayName(vKey),
          service: svc,
          stock_count: info.total,
          count: 0,
          live_count: 0,
          first_ts: 0,
          live_first_ts: 0,
          latest_ts: 0,
          has_stock: true,
          live_buckets: new Array(12).fill(0),
          today_buckets: new Array(12).fill(0),
        });
      }
    }
  }

  const allRows = [...groups.values()];
  const maxCount = Math.max(1, ...allRows.map((r) => r.count));
  const formatted = allRows.map((r) => {
    const isLive = r.latest_ts >= liveCutoff;
    const spd = r.live_count >= fastMin ? "fast" : (r.live_count >= medMin ? "med" : "slow");
    return {
      ...r,
      is_live: isLive,
      is_new: r.first_ts > 0 && r.first_ts >= (now - 1800),
      speed: spd,
      start_time: formatBdClock(r.first_ts),
      live_start_time: formatBdClock(r.live_first_ts || r.first_ts),
      latest_time: formatBdClock(r.latest_ts),
      bar_pct: Math.max(16, Math.min(100, Math.round((r.count / maxCount) * 100))),
    };
  });
  const liveList = formatted.filter((r) => r.is_live).sort((a, b) => b.live_count - a.live_count || b.count - a.count || b.latest_ts - a.latest_ts);
  const todayList = formatted.sort((a, b) => (b.is_live ? 1 : 0) - (a.is_live ? 1 : 0) || b.count - a.count || (b.stock_count || 0) - (a.stock_count || 0));
  const pastList = [...pastGroups.values()]
    .map((r) => ({
      ...r,
      start_time: formatBdClock(r.first_ts),
      latest_time: formatBdClock(r.latest_ts),
      day_tag: formatBdDayTag(r.latest_ts, todayStartUtc),
    }))
    .sort((a, b) => b.latest_ts - a.latest_ts || b.count - a.count || (b.sold_count || b.added_count || 0) - (a.sold_count || a.added_count || 0))
    .slice(0, 60);

  const liveCountries = new Set(liveList.map((r) => r.dial)).size;
  const todayCountries = new Set(todayList.map((r) => r.dial)).size;
  const pastCountries = new Set(pastList.map((r) => r.dial)).size;

  const refEv = latestEv || lastRow;
  let latestPayload = null;
  if (refEv) {
    const evVariant = normVariantKey(refEv.country || "");
    const [d] = splitCountryProvider(evVariant);
    const rawNum = String(refEv.number || "").replace(/[^\d]/g, "");
    const masked = rawNum.length >= 6 ? `+${rawNum.slice(0, 3)}***${rawNum.slice(-3)}` : rawNum;
    const evSvc = resolveCanonSvc(refEv.service || "Unknown");
    const evMatch = liveList.find((r) => r.service === evSvc && (normVariantKey(r.country) === evVariant || r.dial === d))
      || todayList.find((r) => r.service === evSvc && (normVariantKey(r.country) === evVariant || r.dial === d));
    const dispCountry = evMatch ? evMatch.country : (evVariant || d || String(refEv.country || ""));
    latestPayload = {
      id: Number(refEv.id || refEv.ts || 0),
      ts: Number(refEv.ts || 0),
      time: formatBdClock(refEv.ts),
      country_name: getCountryDisplayName(dispCountry),
      flag: getCountryFlagUnicode(dispCountry),
      iso: resolveCountryIso(dispCountry),
      service: evSvc,
      masked_num: masked,
      live_count: evMatch ? Number(evMatch.live_count || 1) : 1,
    };
  }

  const iconSvcs = new Set([...svcSet, ...pastSvcSet, ...Object.keys(platforms || {}), ...(latestPayload?.service ? [latestPayload.service] : [])]);
  const serviceIcons = {};
  for (const sName of iconSvcs) {
    const pObj = getPlatformObj(sName, platforms);
    if (pObj?.icon_url) serviceIcons[sName] = pObj.icon_url;
    else if (pObj?.icon) serviceIcons[sName] = pObj.icon;
    else if (pObj?.normal_icon) serviceIcons[sName] = pObj.normal_icon;
  }

  return {
    ok: true,
    now,
    live_window_mins: windowMins,
    fast_min: fastMin,
    med_min: medMin,
    live_countries: liveCountries,
    today_countries: todayCountries,
    past_countries: pastCountries,
    last_otp_time: latestPayload ? latestPayload.time : "—",
    latest_event: latestPayload,
    platforms: [...svcSet],
    service_icons: serviceIcons,
    live_list: liveList,
    today_list: todayList,
    past_list: pastList,
  };
}

function renderTrafficAppHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Nexor Traffic</title>
<script async src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#ebf1f9;color:#0f172a;min-height:100vh;padding:12px 12px 28px}
  .wrap{max-width:480px;margin:0 auto}
  .hero{background:linear-gradient(145deg,#1d4ed8,#1e3a8a 60%,#172554);border-radius:20px;padding:14px;color:#fff;box-shadow:0 10px 28px rgba(30,58,138,.28);margin-bottom:12px}
  .hero-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .hero-l{display:flex;align-items:center;gap:10px}
  .icon-btn{width:34px;height:34px;border-radius:10px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;cursor:pointer}
  .brand-ring{width:40px;height:40px;border-radius:50%;background:#0f172a;border:2.5px solid #fbbf24;display:flex;align-items:center;justify-content:center;font-size:19px;box-shadow:0 0 12px rgba(251,191,36,.35)}
  .brand-title{font-size:17px;font-weight:800;letter-spacing:-.2px}
  .brand-title span{color:#fbbf24}
  .hero-r{display:flex;align-items:center;gap:8px}
  .crown{font-size:22px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.3))}
  .bell-btn{width:34px;height:34px;border-radius:50%;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22);color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;cursor:pointer;position:relative}
  .bell-btn.muted{opacity:.55}
  .bell-badge{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#ef4444;color:#fff;font-size:10px;font-weight:800;display:none;align-items:center;justify-content:center;border:1.5px solid #1e3a8a}
  .ticker{background:linear-gradient(180deg,rgba(15,23,42,.55),rgba(15,23,42,.72));background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);background-size:24px 24px;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px 14px;margin-bottom:12px;min-height:66px;display:flex;flex-direction:column;justify-content:center}
  .tk-lbl{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.7px;color:#93c5fd;margin-bottom:4px}
  .tk-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 8px #22c55e;animation:pulse 1.5s infinite}
  @keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.8)}}
  .tk-txt{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px;font-weight:600;color:#dbeafe;padding:2px 0}
  .tk-pill{display:inline-flex;align-items:center;gap:5px;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;font-size:12px;font-weight:800;padding:4px 10px;border-radius:99px;box-shadow:0 0 14px rgba(34,197,94,.45);flex-shrink:0}
  .tk-amber{display:inline-flex;align-items:center;gap:5px;color:#fbbf24;font-size:11.5px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .vol-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .vol-btn{background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.18);color:#e2e8f0;font-size:11.5px;font-weight:700;padding:6px 12px;border-radius:99px;cursor:pointer;display:flex;align-items:center;gap:4px}
  .vol-btn:active{transform:scale(.95)}
  .eq{display:flex;align-items:center;gap:4px;height:20px}
  .eq i{display:block;width:3.5px;border-radius:4px;background:rgba(147,197,253,.35);transform-origin:center;animation:eqDance .9s ease-in-out infinite}
  .eq i.on{background:linear-gradient(180deg,#4ade80,#38bdf8)}
  @keyframes eqDance{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1.15)}}
  @keyframes waveBob{0%,100%{transform:translateY(2.5px) scaleY(.82)}50%{transform:translateY(-2.5px) scaleY(1.14)}}
  @keyframes waveSlide{0%,100%{transform:translateX(0)}50%{transform:translateX(-42%)}}
  @keyframes barRun{0%{transform:translateX(-55%)}100%{transform:translateX(155%)}}
  .wave-osc{transform-origin:center;animation:waveBob 2.2s ease-in-out infinite}
  .wave-scroll{animation:waveSlide 4.5s linear infinite}
  .stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
  .st-card{border-radius:16px;padding:12px;display:flex;align-items:center;gap:10px;position:relative;overflow:hidden;box-shadow:0 2px 10px rgba(15,23,42,.05)}
  .st-green{background:linear-gradient(135deg,#ecfdf5,#dcfce7);border:1px solid #bbf7d0}
  .st-green::after{content:"🌐";position:absolute;right:6px;bottom:-4px;font-size:32px;opacity:.14;pointer-events:none}
  .st-purple{background:linear-gradient(135deg,#faf5ff,#f3e8ff);border:1px solid #e9d5ff}
  .st-ico{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:19px;color:#fff;flex-shrink:0}
  .st-green .st-ico{background:linear-gradient(135deg,#10b981,#059669)}
  .st-purple .st-ico{background:linear-gradient(135deg,#8b5cf6,#6d28d9)}
  .st-val{font-size:16px;font-weight:800;color:#0f172a;line-height:1.15}
  .st-sub{font-size:11px;color:#475569;margin-top:2px;font-weight:500}
  .st-dot{position:absolute;top:9px;right:9px;width:8px;height:8px;border-radius:50%;background:#4ade80}
  .pills{display:flex;gap:7px;overflow-x:auto;padding-bottom:6px;margin-bottom:12px;scrollbar-width:none}
  .pills::-webkit-scrollbar{display:none}
  .pill{flex-shrink:0;background:#fff;border:1px solid #e2e8f0;color:#1e293b;border-radius:99px;padding:7px 13px;font-size:12.5px;font-weight:700;display:flex;align-items:center;gap:6px;cursor:pointer;box-shadow:0 1px 4px rgba(15,23,42,.04)}
  .pill.active{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;border-color:#2563eb;box-shadow:0 4px 12px rgba(37,99,235,.28)}
  .svc-dot{width:18px;height:18px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#fff;flex-shrink:0}
  .sec-hdr{display:flex;align-items:center;justify-content:space-between;margin:12px 2px 8px}
  .sec-l{display:flex;align-items:center;gap:7px;font-size:15px;font-weight:800;color:#0f172a}
  .sec-r{font-size:12px;color:#64748b;font-weight:600}
  .sec-r.blue{color:#2563eb;font-weight:700}
  .card{background:#fff;border-radius:18px;border:1px solid #e2e8f0;box-shadow:0 2px 12px rgba(15,23,42,.04);overflow:hidden}
  .empty-box{padding:18px 14px;text-align:center;color:#475569;font-size:13px;line-height:1.45;font-weight:500}
  .row{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:10px 11px;border-bottom:1px solid #f1f5f9}
  .row:last-child{border-bottom:0}
  .row-l{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
  .flag-box{width:28px;height:21px;border-radius:6px;background:#f1f5f9;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:15px}
  .flag-box img{width:100%;height:100%;object-fit:cover;display:block}
  .c-info{min-width:0;flex:1}
  .c-name{font-size:13.5px;font-weight:700;color:#0f172a;line-height:1.22;word-break:break-word}
  .c-svc{display:flex;align-items:center;gap:5px;font-size:12px;color:#334155;font-weight:600;margin-top:2px}
  .mid-bar{width:62px;height:3.5px;border-radius:99px;background:#e2e8f0;overflow:hidden;flex-shrink:0}
  .mid-fill{height:100%;background:#2563eb;border-radius:99px}
  .row-r{text-align:right;flex-shrink:0}
  .start-t{font-size:11.5px;font-weight:700;color:#16a34a;margin-bottom:4px;white-space:nowrap}
  .try-btn{background:#fff;border:1.5px solid #3b82f6;color:#2563eb;font-size:12px;font-weight:700;padding:4px 12px;border-radius:99px;cursor:pointer;white-space:nowrap}
  .run-pill{background:#f0fdf4;border:1.5px solid #86efac;color:#15803d;font-size:11.5px;font-weight:700;padding:4px 10px;border-radius:99px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
  .run-dot{width:6px;height:6px;border-radius:50%;background:#16a34a;display:inline-block}
  .try-btn:active{background:#eff6ff;transform:scale(.96)}
  .try-btn:disabled{opacity:.55}
  .live-stack{display:flex;flex-direction:column;gap:10px}
  .live-card{background:#fff;border-radius:18px;border:1.5px solid #bbf7d0;padding:12px 13px;box-shadow:0 4px 16px rgba(34,197,94,.11)}
  .lc-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
  .lc-l{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
  .lc-country{font-size:15px;font-weight:800;color:#0f172a}
  .lc-svc{display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:700;color:#334155}
  .new-tag{background:#ef4444;color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:6px;letter-spacing:.3px}
  .spd-pill{display:flex;align-items:center;gap:6px;padding:4px 10px;border-radius:12px;border:1px solid #fde68a;background:#fffbeb;flex-shrink:0}
  .spd-pill.med{border-color:#bfdbfe;background:#eff6ff}
  .spd-pill.fast{border-color:#bbf7d0;background:#f0fdf4}
  .spd-meta{line-height:1.1}
  .spd-lbl{font-size:8.5px;font-weight:800;color:#64748b;letter-spacing:.5px}
  .spd-val{font-size:11.5px;font-weight:800;color:#d97706}
  .spd-pill.med .spd-val{color:#2563eb}
  .spd-pill.fast .spd-val{color:#16a34a}
  .lc-wave{width:100%;height:38px;margin:2px 0 6px}
  .lc-bot{display:flex;align-items:center;justify-content:space-between;gap:10px}
  .lc-stat{flex:1;min-width:0}
  .lc-recv{display:flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;color:#15803d;margin-bottom:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .prog-stripe{height:5px;border-radius:99px;background:#dcfce7;overflow:hidden;position:relative}
  .prog-stripe i{display:block;height:100%;width:48%;border-radius:99px;background:linear-gradient(90deg,#4ade80,#16a34a,#4ade80);animation:barRun 1.7s ease-in-out infinite}
  .get-num-btn{background:linear-gradient(135deg,#22c55e,#16a34a);border:0;color:#fff;font-size:12.5px;font-weight:800;padding:8px 14px;border-radius:99px;cursor:pointer;white-space:nowrap;box-shadow:0 4px 12px rgba(22,163,74,.3)}
  .get-num-btn:active{transform:scale(.96)}
  .get-num-btn:disabled{opacity:.6}
  .mini-wave{width:54px;height:24px;flex-shrink:0}
  .row.past{opacity:.86}
  .past-t{font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;white-space:nowrap}
  .out-pill{display:inline-block;background:#f1f5f9;border:1px solid #cbd5e1;color:#64748b;font-size:11px;font-weight:700;padding:4px 10px;border-radius:99px;white-space:nowrap}
  .toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:#0f172a;color:#fff;padding:8px 16px;border-radius:99px;font-size:12.5px;font-weight:600;display:none;z-index:50;box-shadow:0 6px 20px rgba(0,0,0,.25)}
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div class="hero-top">
      <div class="hero-l">
        <button class="icon-btn" onclick="loadTraffic(true)" title="Refresh">🔄</button>
        <div class="brand-ring">📊</div>
        <div class="brand-title">Nexor <span>Traffic</span></div>
      </div>
      <div class="hero-r">
        <span class="crown">👑</span>
        <button class="bell-btn" id="bellBtn" onclick="toggleMute()" title="Sound">🔔<span class="bell-badge" id="bellBadge">0</span></button>
      </div>
    </div>
    <div class="ticker">
      <div class="tk-lbl"><span class="tk-dot"></span> LIVE OTP</div>
      <div class="tk-txt" id="tickerTxt"><span>⚡ Running &middot; OTP Receiving...</span></div>
    </div>
    <div class="vol-row">
      <button class="vol-btn" onclick="chgVol(-1)">🔉 Vol &minus;</button>
      <div class="eq" id="eqBars"></div>
      <button class="vol-btn" onclick="chgVol(1)">🔊 Vol +</button>
    </div>
  </div>

  <div class="stats">
    <div class="st-card st-green">
      <div class="st-ico">📶</div>
      <div>
        <div class="st-val" id="liveCountries">0 countries</div>
        <div class="st-sub">working right now</div>
      </div>
    </div>
    <div class="st-card st-purple">
      <div class="st-dot"></div>
      <div class="st-ico">🕒</div>
      <div>
        <div class="st-val" id="lastTime">⚡ Running</div>
        <div class="st-sub">OTP stream active</div>
      </div>
    </div>
  </div>

  <div class="pills" id="platPills"></div>

  <div class="sec-hdr">
    <div class="sec-l"><span class="tk-dot" style="width:10px;height:10px"></span> Live now</div>
    <div class="sec-r" id="liveWinNote">tap Get Number to start</div>
  </div>
  <div id="liveBox">
    <div class="card"><div class="empty-box">No country is giving OTPs right now.<br>The moment one starts, it shows up here.</div></div>
  </div>

  <div class="sec-hdr">
    <div class="sec-l">🕒 Today's traffic</div>
    <div class="sec-r blue" id="todayCnt">0 countries today</div>
  </div>
  <div class="card" id="todayBox">
    <div class="empty-box">Loading today's traffic...</div>
  </div>

  <div class="sec-hdr" style="margin-top:16px">
    <div class="sec-l">🕘 Past traffic</div>
    <div class="sec-r" id="pastCnt">0 finished</div>
  </div>
  <div class="card" id="pastBox">
    <div class="empty-box">No past out-of-stock traffic.</div>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
const tg = window.Telegram && window.Telegram.WebApp;
if (tg) { try { tg.ready(); tg.expand(); } catch(e){} }
window.addEventListener("load", () => { try { if (window.Telegram && window.Telegram.WebApp) { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } } catch(e){} });
const urlParams = new URLSearchParams(location.search);
const tgUid = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) ? String(tg.initDataUnsafe.user.id) : "";
let uid = tgUid || urlParams.get("uid") || "";
try { if (uid) localStorage.setItem("bot_uid", uid); else uid = localStorage.getItem("bot_uid") || ""; } catch(e){}
let activePlat = "ALL", volLevel = 5, muted = false, lastEventId = 0, cachedData = null;

const svcMeta = {
  WhatsApp: { bg: "#16a34a", ch: "W" },
  Facebook: { bg: "#1877f2", ch: "f" },
  Telegram: { bg: "#0284c7", ch: "T" },
  TikTok: { bg: "#0f172a", ch: "♪" },
  Tiktok: { bg: "#0f172a", ch: "♪" },
  Instagram: { bg: "#e11d48", ch: "I" },
  Google: { bg: "#ea4335", ch: "G" },
  IMO: { bg: "#2563eb", ch: "i" },
  rednote: { bg: "#ef4444", ch: "R" },
  Uber: { bg: "#111827", ch: "U" },
  Alligator: { bg: "#ec4899", ch: "A" },
  Twitter: { bg: "#0f172a", ch: "𝕏" },
  Discord: { bg: "#5865f2", ch: "D" },
  Snapchat: { bg: "#eab308", ch: "S" },
  Amazon: { bg: "#f97316", ch: "a" }
};
function esc(s){return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/'/g,"&#39;").replace(/"/g,"&quot;");}
let customIcons = {};
function svcBadge(s){
  const ci = customIcons[s];
  if (ci && /^https?:/i.test(String(ci)) && String(ci).includes("://")) return '<span class="svc-dot" style="background:transparent;overflow:hidden"><img src="'+esc(ci)+'" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:6px"></span>';
  if (ci) return '<span class="svc-dot" style="background:#1e293b;font-size:13px">'+esc(ci)+'</span>';
  const m = svcMeta[s] || { bg: "#4f46e5", ch: String(s||"S")[0].toUpperCase() };
  return '<span class="svc-dot" style="background:'+m.bg+'">'+esc(m.ch)+'</span>';
}
function flagHtml(r){
  if (r.iso) return '<div class="flag-box"><img src="https://flagcdn.com/w40/'+esc(r.iso)+'.png" data-f="'+esc(r.flag||'🏳️')+'" alt="" onerror="this.replaceWith(document.createTextNode(this.dataset.f))"></div>';
  return '<div class="flag-box">'+esc(r.flag||'🏳️')+'</div>';
}
function showToast(msg){
  const el = document.getElementById("toast");
  el.textContent = msg; el.style.display = "block";
  clearTimeout(el._t); el._t = setTimeout(() => { el.style.display = "none"; }, 2200);
}
function renderEq(){
  const eq = document.getElementById("eqBars");
  const heights = [9,14,18,11,19,15,20,13,18,10,16,12,9];
  const activeCnt = muted ? 0 : Math.round((volLevel / 10) * heights.length);
  eq.innerHTML = heights.map((h, i) => '<i class="'+(i<activeCnt?'on':'')+'" style="height:'+h+'px;animation-delay:'+(i*0.09).toFixed(2)+'s;animation-duration:'+(0.75+(i%4)*0.14).toFixed(2)+'s"></i>').join("");
}
function chgVol(d){
  volLevel = Math.max(0, Math.min(10, volLevel + d * 2));
  if (volLevel > 0 && muted) muted = false;
  if (volLevel === 0) muted = true;
  document.getElementById("bellBtn").classList.toggle("muted", muted);
  renderEq();
  playBeep(true);
  showToast(muted ? "Sound muted" : "Volume: " + (volLevel * 10) + "%");
}
function toggleMute(){
  muted = !muted;
  document.getElementById("bellBtn").classList.toggle("muted", muted);
  renderEq();
  if (!muted) playBeep(true);
}
let audioCtx = null;
function getAudioCtx(){
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}
function playBeep(forceTest){
  if (muted || volLevel <= 0) return;
  try{
    const ctx = getAudioCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = forceTest ? 740 : 880;
    g.gain.value = (volLevel / 10) * 0.08;
    osc.connect(g); g.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.12);
  }catch(e){}
}
document.addEventListener("touchstart", () => { try { getAudioCtx(); } catch(e){} }, { once: true, passive: true });
function setPlat(p){
  activePlat = p;
  if (cachedData) renderView(cachedData);
}
function sparkSvg(pts, w, h, endDot, strokeCol){
  const col = strokeCol || "#2563eb";
  const fillCol = col === "#22c55e" ? "rgba(34,197,94,0.14)" : (strokeCol ? "rgba(148,163,184,0.12)" : "rgba(59,130,246,0.10)");
  const rawArr = Array.isArray(pts) && pts.length >= 2 ? pts : [0,0,0,0,0,0];
  const isFlat = Math.max(0, ...rawArr) <= 0;
  const arr = isFlat ? [1.2, 2.5, 1.4, 3.1, 1.8, 3.4, 2.0, 2.9, 1.5, 3.2, 1.7, 2.6] : rawArr;
  const maxV = Math.max(1, ...arr), pad = 5, uw = w - (endDot ? 10 : 4), uh = h - pad * 2;
  const buildWave = (vals, xOffset, spanW) => {
    const coords = vals.map((v, i) => [xOffset + (i / (vals.length - 1)) * spanW, h - pad - (v / maxV) * uh]);
    let d = "M" + coords[0][0].toFixed(1) + "," + coords[0][1].toFixed(1);
    for (let i = 1; i < coords.length; i++) {
      const xc = ((coords[i - 1][0] + coords[i][0]) / 2).toFixed(1);
      const yc = ((coords[i - 1][1] + coords[i][1]) / 2).toFixed(1);
      d += " Q" + coords[i - 1][0].toFixed(1) + "," + coords[i - 1][1].toFixed(1) + " " + xc + "," + yc;
    }
    const last = coords[coords.length - 1];
    d += " L" + last[0].toFixed(1) + "," + last[1].toFixed(1);
    return { d, coords, last };
  };
  const loopVals = arr.concat(arr.slice(1));
  const w1 = buildWave(loopVals, 0, uw * 2);
  const area = w1.d + " L" + w1.last[0].toFixed(1) + "," + h + " L" + w1.coords[0][0].toFixed(1) + "," + h + " Z";
  const single = buildWave(arr, 2, uw);
  const dot = endDot ? '<circle cx="'+single.last[0].toFixed(1)+'" cy="'+single.last[1].toFixed(1)+'" r="4" fill="#fff" stroke="'+col+'" stroke-width="2.2"><animate attributeName="r" values="3.5;5.2;3.5" dur="1.3s" repeatCount="indefinite"/></circle>' : "";
  return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none" style="width:100%;height:100%;display:block;overflow:hidden">'
    + '<g class="wave-osc"><g class="wave-scroll">'
    + '<path d="'+area+'" fill="'+fillCol+'"/>'
    + '<path d="'+w1.d+'" fill="none" stroke="'+col+'" stroke-width="2" stroke-linecap="round"/>'
    + '</g></g>'
    + dot + '</svg>';
}
function speedGauge(spd){
  const cfg = spd === "fast" ? { cls: "fast", txt: "⚡ Fast", rot: 45, stroke: "#16a34a", arc: "M3 15 A10 10 0 0 1 23 15" }
    : (spd === "med" ? { cls: "med", txt: "⚡ Medium", rot: 0, stroke: "#2563eb", arc: "M3 15 A10 10 0 0 1 13 5" }
    : { cls: "", txt: "⚡ Slow", rot: -45, stroke: "#d97706", arc: "M3 15 A10 10 0 0 1 7 7" });
  return '<div class="spd-pill '+cfg.cls+'">'
    + '<svg width="26" height="18" viewBox="0 0 26 18"><path d="M3 15 A10 10 0 0 1 23 15" fill="none" stroke="#e2e8f0" stroke-width="3" stroke-linecap="round"/><path d="'+cfg.arc+'" fill="none" stroke="'+cfg.stroke+'" stroke-width="3" stroke-linecap="round"/><g transform="translate(13,15) rotate('+cfg.rot+')"><line x1="0" y1="0" x2="0" y2="-8" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/></g><circle cx="13" cy="15" r="2" fill="#0f172a"/></svg>'
    + '<div class="spd-meta"><div class="spd-lbl">SPEED</div><div class="spd-val">'+cfg.txt+'</div></div></div>';
}
function liveCardHtml(r){
  const newBadge = r.is_new ? '<span class="new-tag">NEW</span>' : '';
  const winM = (cachedData && cachedData.live_window_mins) ? cachedData.live_window_mins : 10;
  return '<div class="live-card">'
    + '<div class="lc-top"><div class="lc-l">' + flagHtml(r)
    + '<span class="lc-country">' + esc(r.name) + '</span>'
    + '<span class="lc-svc">' + svcBadge(r.service) + '<span>' + esc(r.service) + '</span></span>' + newBadge + '</div>'
    + speedGauge(r.speed) + '</div>'
    + '<div class="lc-wave">' + sparkSvg(r.live_buckets, 300, 38, true, "#22c55e") + '</div>'
    + '<div class="lc-bot"><div class="lc-stat">'
    + '<div class="lc-recv">⚡ <span>OTP Receiving &middot; Running (' + esc(r.live_start_time || r.start_time) + ')</span></div>'
    + '<div class="prog-stripe"><i></i></div></div>'
    + '<button class="get-num-btn" data-svc="' + esc(r.service) + '" data-country="' + esc(r.country) + '">⚡ Get Number &rarr;</button>'
    + '</div></div>';
}
function rowHtml(r){
  const stLine = r.count > 0
    ? ('⚡ OTP Receiving &middot; ' + esc(r.start_time))
    : ('📦 ' + (r.stock_count || 0) + ' in stock');
  const waveCol = r.is_live ? "#22c55e" : null;
  const actBtn = r.is_live
    ? ('<button class="run-pill" data-svc="' + esc(r.service) + '" data-country="' + esc(r.country) + '"><span class="run-dot"></span>Running Traffic</button>')
    : ('<button class="try-btn" data-svc="' + esc(r.service) + '" data-country="' + esc(r.country) + '">Try now &rarr;</button>');
  return '<div class="row">'
    + '<div class="row-l">' + flagHtml(r)
    + '<div class="c-info"><div class="c-name">' + esc(r.name) + '</div>'
    + '<div class="c-svc">' + svcBadge(r.service) + '<span>' + esc(r.service) + '</span></div></div></div>'
    + '<div class="mini-wave">' + sparkSvg(r.today_buckets, 76, 26, false, waveCol) + '</div>'
    + '<div class="row-r"><div class="start-t">' + stLine + '</div>' + actBtn + '</div>'
    + '</div>';
}
function pastRowHtml(r){
  const statTxt = r.count > 0
    ? ('⚡ Worked &middot; ' + esc(r.day_tag) + ' &middot; ' + esc(r.latest_time))
    : ((r.sold_count || r.added_count) ? ('Stock: ' + (r.sold_count || r.added_count) + ' used &middot; ' + esc(r.day_tag)) : (esc(r.day_tag) + ' &middot; ' + esc(r.latest_time)));
  return '<div class="row past">'
    + '<div class="row-l">' + flagHtml(r)
    + '<div class="c-info"><div class="c-name">' + esc(r.name) + '</div>'
    + '<div class="c-svc">' + svcBadge(r.service) + '<span>' + esc(r.service) + '</span></div></div></div>'
    + '<div class="mini-wave">' + sparkSvg(r.today_buckets, 76, 26, false, "#94a3b8") + '</div>'
    + '<div class="row-r"><div class="past-t">' + statTxt + '</div>'
    + '<span class="out-pill">Out of Stock</span></div>'
    + '</div>';
}
function renderView(data){
  customIcons = data.service_icons || {};
  const plats = data.platforms || [];
  if (activePlat !== "ALL" && !plats.includes(activePlat)) activePlat = "ALL";
  document.getElementById("platPills").innerHTML =
    '<button class="pill '+(activePlat==="ALL"?"active":"")+'" data-plat="ALL">⊞ All Platforms</button>'
    + plats.map((p) => '<button class="pill '+(activePlat===p?"active":"")+'" data-plat="'+esc(p)+'">'+svcBadge(p)+' '+esc(p)+'</button>').join("");

  const filterFn = (r) => activePlat === "ALL" || r.service === activePlat;
  const liveRows = (data.live_list || []).filter(filterFn);
  const todayRows = (data.today_list || []).filter(filterFn);
  const pastRows = (data.past_list || []).filter(filterFn);

  const liveC = activePlat === "ALL" ? (data.live_countries || 0) : new Set(liveRows.map((r) => r.dial)).size;
  const todayC = activePlat === "ALL" ? (data.today_countries || 0) : new Set(todayRows.map((r) => r.dial)).size;
  const pastC = activePlat === "ALL" ? (data.past_countries || 0) : new Set(pastRows.map((r) => r.dial)).size;
  document.getElementById("liveCountries").textContent = liveC + (liveC === 1 ? " country" : " countries");
  const winEl = document.getElementById("liveWinNote");
  if (winEl) winEl.textContent = "Last " + (data.live_window_mins || 60) + "m • tap Get Number";
  document.getElementById("lastTime").textContent = liveC > 0 ? "⚡ Receiving" : "⚡ Running";
  document.getElementById("todayCnt").textContent = todayC + (todayC === 1 ? " country today" : " countries today");
  document.getElementById("pastCnt").textContent = pastC + (pastC === 1 ? " country finished" : " countries finished");

  const badge = document.getElementById("bellBadge");
  if (badge) {
    const cnt = liveRows.length;
    badge.textContent = String(cnt);
    badge.style.display = cnt > 0 ? "flex" : "none";
  }

  const liveEl = document.getElementById("liveBox");
  liveEl.innerHTML = liveRows.length
    ? '<div class="live-stack">' + liveRows.map(liveCardHtml).join("") + '</div>'
    : '<div class="card"><div class="empty-box">No country is giving OTPs right now.<br>The moment one starts, it shows up here.</div></div>';

  const todayEl = document.getElementById("todayBox");
  todayEl.innerHTML = todayRows.length
    ? todayRows.map(rowHtml).join("")
    : '<div class="empty-box">No stocked OTP traffic today right now.</div>';

  const pastEl = document.getElementById("pastBox");
  pastEl.innerHTML = pastRows.length
    ? pastRows.map(pastRowHtml).join("")
    : '<div class="empty-box">No past out-of-stock traffic.</div>';
}
async function tryNow(btnEl, svc, country){
  const origHtml = btnEl.innerHTML;
  btnEl.disabled = true; btnEl.textContent = "Opening...";
  try{
    if (!uid) {
      showToast("Open inside Telegram bot to select a service");
      btnEl.disabled = false; btnEl.innerHTML = origHtml;
      return;
    }
    const res = await fetch("/api/traffic-try", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, service: svc, country, mode: "select_service" })
    });
    const out = await res.json().catch(() => ({ ok: false }));
    if (out.ok) {
      if (out.joined_required) {
        showToast("Join required channels in bot chat first!");
        btnEl.disabled = false; btnEl.innerHTML = origHtml;
      } else {
        showToast("Select a Service opened in chat!");
        btnEl.disabled = false; btnEl.innerHTML = origHtml;
        if (tg) setTimeout(() => { try { tg.close(); } catch(e){} }, 350);
      }
    } else {
      showToast(out.error || "Check bot chat");
      btnEl.disabled = false; btnEl.innerHTML = origHtml;
    }
  }catch(e){
    btnEl.disabled = false; btnEl.innerHTML = origHtml;
  }
}
async function loadTraffic(manual){
  try{
    const res = await fetch("/api/traffic?t=" + Date.now(), { cache: "no-store" });
    const data = await res.json();
    if (!data.ok) {
      if (!cachedData) document.getElementById("todayBox").innerHTML = '<div class="empty-box">' + esc(data.error || "Unable to load traffic. Tap 🔄 to retry.") + '</div>';
      if (manual) showToast(data.error || "Failed to refresh");
      return;
    }
    cachedData = data;
    if (data.latest_event) {
      const ev = data.latest_event;
      const age = (data.now || 0) - (ev.ts || 0);
      if (lastEventId && ev.id !== lastEventId) {
        playBeep(false);
      }
      lastEventId = ev.id;
      const pillFlag = ev.iso ? '<img src="https://flagcdn.com/w40/'+esc(ev.iso)+'.png" style="width:16px;height:12px;border-radius:3px;object-fit:cover" alt="">' : esc(ev.flag||'🌍');
      document.getElementById("tickerTxt").innerHTML = (age <= ((data.live_window_mins || 60) * 60))
        ? '<span class="tk-amber">⚡ Running OTP &middot; ' + esc(ev.service) + ' (' + esc(ev.country_name || "Live") + ')</span>'
          + '<span class="tk-pill">' + pillFlag + ' Receiving</span>'
        : '<span style="margin:0 auto;color:#93c5fd">⚡ Running &middot; OTP Receiving...</span>';
    } else {
      document.getElementById("tickerTxt").innerHTML = '<span style="margin:0 auto;color:#93c5fd">⚡ Running &middot; OTP Receiving...</span>';
    }
    renderView(data);
    if (manual) showToast("Traffic refreshed");
  }catch(e){
    if (!cachedData) {
      document.getElementById("todayBox").innerHTML = '<div class="empty-box">Error: ' + esc((e && e.message) ? e.message : "Unable to load traffic") + ' (Tap 🔄 to retry)</div>';
    } else if (manual) {
      showToast("Error: " + ((e && e.message) ? e.message : "Network error"));
    }
  }
}
document.addEventListener("click", function(ev){
  const pBtn = ev.target.closest("[data-plat]");
  if (pBtn) { setPlat(pBtn.getAttribute("data-plat") || "ALL"); return; }
  const tBtn = ev.target.closest("[data-svc]");
  if (tBtn) { tryNow(tBtn, tBtn.getAttribute("data-svc") || "", tBtn.getAttribute("data-country") || ""); }
});
renderEq();
loadTraffic(false);
setInterval(() => { if (!document.hidden) loadTraffic(false); }, 12000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadTraffic(false); });
</script>
</body>
</html>`;
}

async function formatWalletMessage(db, uid, walletConfig) {
  const [rawUser, recent] = await Promise.all([db.getUser(uid), db.getWithdrawals(null, uid, 5)]);
  const user = rawUser || {}, bal = Number(user.balance || 0), cur = getUserCurrency(user, walletConfig), usdRate = getUsdRate(walletConfig);
  const wList = Object.entries(walletConfig.withdraw_methods || {}).map(([m, d]) => `${tgEmoji(d.emoji_id || CUSTOM_EMOJIS.set_wallet, "📱")} <b>${escapeHtml(m)}:</b> ${user.wallets?.[m] ? `<code>${escapeHtml(user.wallets[m])}</code> ✅` : "<i>Not Set</i> ⚠️"}`);
  const hLines = recent.map((w) => `• <b>${fmtCurrency(w.amount, cur, walletConfig)}</b> via ${escapeHtml(w.method)} (${w.account ? `<code>${escapeHtml(w.account)}</code>` : "N/A"}) — <b>${formatWdStatusBadge(w.status)}</b>`);
  const curBadge = cur === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)";
  const wdBadge = walletConfig?.withdraw_enabled !== false ? "🟢 Open" : "🔴 Closed by Admin";
  return `<blockquote>${tgEmoji(CUSTOM_EMOJIS.wallet, "💰")} <b>YOUR WALLET</b>\n👤 ${escapeHtml(user.name || uid)} (<code>${uid}</code>) • <b>${curBadge}</b></blockquote>\n\n💵 <b>Balance:</b> ${fmtDualCurrency(bal, cur, walletConfig)}\n💸 <b>Withdrawals:</b> ${wdBadge}\n💱 <b>Rate:</b> <code>$1 = ৳${usdRate.toFixed(2)}</code>\n👥 <b>Referrals:</b> ${user.referral_count || 0} • <b>Earned:</b> <b>${fmtCurrency(user.referral_earnings || 0, cur, walletConfig, { code: true })}</b>\n\n<b>💳 Wallets:</b>\n${wList.join("\n")}\n\n<b>📜 Recent Withdrawals:</b>\n${hLines.length ? hLines.join("\n") : "<i>None yet</i>"}`;
}
async function formatProfileStatusMessage(db, uid, walletConfig, platforms) {
  const [user, stats, lb, recentWds] = await Promise.all([
    db.getUser(uid),
    db.getUserProfileStats(uid),
    db.getLeaderboard(),
    db.getWithdrawals(null, uid, 3),
  ]);
  const u = user || {};
  const bal = Number(u.balance || 0);
  const totalEarned = Number((bal + Number(stats.totalWithdrawnOrPending || 0)).toFixed(2));
  const cur = getUserCurrency(u, walletConfig);
  const curBadge = cur === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)";
  const joinedStr = u.joined ? new Date(u.joined * 1000).toISOString().slice(0, 16).replace("T", " ") : "N/A";
  const seenStr = u.last_seen ? new Date(u.last_seen * 1000).toISOString().slice(0, 16).replace("T", " ") : "Now";
  const ci = getCycleInfo(nowTs(), lb.settings || {});
  const cycleOtps = lb.daily_stats?.[ci.cycle_key]?.[String(uid)] || 0;
  const lvl = calculateUserLevel(lb, uid, ci.cycle_key);
  const lvlNames = { diamond: "💎 Diamond", gold: "👑 Gold", silver: "🥈 Silver", none: "🎖 Regular" };
  const wList = Object.entries(walletConfig.withdraw_methods || {}).map(([m]) =>
    `  • <b>${escapeHtml(m)}:</b> ${u.wallets?.[m] ? `<code>${escapeHtml(u.wallets[m])}</code> ✅` : "<i>Not Set</i>"}`
  );
  const wdRecentLines = recentWds.map((w) => `  • ${formatWdStatusIcon(w.status)} <b>${fmtCurrency(w.amount, cur, walletConfig)}</b> (${escapeHtml(w.method)})`);
  const curSvc = u.service ? `${getPlatformEmojiHtml(u.service, platforms)} ${escapeHtml(u.service)}` : "None";
  const curCty = u.country ? getCountryButtonLabel(u.country) : "None";
  return (
    `<blockquote>${tgEmoji(CUSTOM_EMOJIS.user, "👤")} <b>USER PROFILE STATUS</b></blockquote>\n\n` +
    `📛 <b>Name:</b> ${escapeHtml(u.name || "User")}\n` +
    `🔗 <b>Username:</b> ${u.username ? "@" + escapeHtml(u.username) : "<i>None</i>"}\n` +
    `🆔 <b>User ID:</b> <code>${uid}</code>\n` +
    `💱 <b>Currency:</b> <b>${curBadge}</b>\n` +
    `📅 <b>Joined:</b> <code>${joinedStr}</code>\n` +
    `🕒 <b>Last Active:</b> <code>${seenStr}</code>\n\n` +
    `💰 <b>Balance:</b> ${fmtDualCurrency(bal, cur, walletConfig)}\n` +
    `📈 <b>Total Earned (Lifetime):</b> ${fmtDualCurrency(totalEarned, cur, walletConfig)}\n` +
    `📩 <b>Total OTPs Received:</b> <b>${stats.totalOtps}</b>\n` +
    `📱 <b>Active Numbers:</b> <b>${stats.activeNumbers}</b>\n` +
    `⚙️ <b>Last Selection:</b> ${curSvc} • ${curCty}\n\n` +
    `🏆 <b>Leaderboard Tier:</b> ${lvlNames[lvl] || "Regular"} (<b>${cycleOtps}</b> OTPs this cycle)\n` +
    `👥 <b>Referrals:</b> <b>${u.referral_count || 0}</b> • <b>Ref Earned:</b> <b>${fmtCurrency(u.referral_earnings || 0, cur, walletConfig, { code: true })}</b>\n` +
    `💸 <b>Withdrawals:</b> <b>${stats.totalWithdrawals}</b> times (Paid: <b>${fmtCurrency(stats.totalPaid, cur, walletConfig, { code: true })}</b>)\n${wdRecentLines.length ? `${wdRecentLines.join("\n")}\n` : ""}\n` +
    `<b>💳 Saved Wallets:</b>\n${wList.length ? wList.join("\n") : "  <i>None configured</i>"}`
  );
}
const CLAIM_BONUS_SCHEMA_V = 3;
const DEFAULT_BONUS_TIERS = [
  { required_otps: 200, reward_bdt: 6 },
  { required_otps: 600, reward_bdt: 12 },
  { required_otps: 1200, reward_bdt: 18 },
  { required_otps: 2000, reward_bdt: 24 },
  { required_otps: 3000, reward_bdt: 30 },
];
function getBonusTierIcon(idx) {
  const icons = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
  return icons[idx] || `🎯`;
}
function getClaimBonusConfig(walletConfig) {
  const cfg = walletConfig?.claim_bonus || {};
  const useSaved = Number(cfg.schema_v || 0) >= CLAIM_BONUS_SCHEMA_V && Array.isArray(cfg.tiers) && cfg.tiers.length >= 1;
  const rawTiers = useSaved ? cfg.tiers.slice(0, 100) : DEFAULT_BONUS_TIERS;
  const tiers = rawTiers.map((t, i) => {
    const fb = DEFAULT_BONUS_TIERS[i] || DEFAULT_BONUS_TIERS[DEFAULT_BONUS_TIERS.length - 1];
    return {
      required_otps: Math.max(1, Math.floor(Number(t?.required_otps || fb.required_otps))),
      reward_bdt: Math.max(0, Number(t?.reward_bdt ?? fb.reward_bdt)),
    };
  });
  return { enabled: cfg.enabled !== false, schema_v: CLAIM_BONUS_SCHEMA_V, tiers };
}
async function saveClaimBonusConfig(db, walletConfig, cfg) {
  walletConfig.claim_bonus = { ...cfg, schema_v: CLAIM_BONUS_SCHEMA_V };
  await db.saveWalletConfig(walletConfig);
  return walletConfig.claim_bonus;
}
function adminBonusSettingsView(walletConfig, page = 0) {
  const cfg = getClaimBonusConfig(walletConfig);
  const perPage = 16;
  const totalPages = Math.max(1, Math.ceil(cfg.tiers.length / perPage));
  const curPage = Math.max(0, Math.min(page, totalPages - 1));
  const offset = curPage * perPage;
  const slice = cfg.tiers.slice(offset, offset + perPage);
  const rows = [
    [btn(cfg.enabled ? "🟢 Claim Bonus: ON" : "🔴 Claim Bonus: OFF", { callback_data: "adm_bonus_toggle", style: cfg.enabled ? "success" : "danger" })],
  ];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(slice.slice(i, i + 2).map((t, j) => {
      const realIdx = offset + i + j;
      return btn(`${getBonusTierIcon(realIdx)} #${realIdx + 1}: ${t.required_otps} → ৳${t.reward_bdt}`, { callback_data: `adm_bonus_tier|${realIdx}`, style: "primary" });
    }));
  }
  if (totalPages > 1) {
    const nav = [];
    if (curPage > 0) nav.push(btn("⬅️ Prev", { callback_data: `adm_bonus_page|${curPage - 1}`, style: "primary" }));
    if (curPage < totalPages - 1) nav.push(btn("Next ➡️", { callback_data: `adm_bonus_page|${curPage + 1}`, style: "primary" }));
    if (nav.length) rows.push(nav);
  }
  const manageRow = [btn("➕ Add Period", { callback_data: "adm_bonus_add_tier", style: "success" })];
  if (cfg.tiers.length > 1) manageRow.push(btn("🗑️ Remove Last", { callback_data: "adm_bonus_del_tier", style: "danger" }));
  rows.push(manageRow);
  rows.push([btn("⚡ Quick Edit All", { callback_data: "adm_bonus_bulk_edit", style: "primary" }), btn("♻️ Reset Default (5)", { callback_data: "adm_bonus_reset_5" })]);
  rows.push([btn("🔙 Back", { callback_data: "adm_reward_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const tierTxt = slice.map((t, i) => {
    const realIdx = offset + i;
    return `• <b>${getBonusTierIcon(realIdx)} Target #${realIdx + 1}:</b> ${t.required_otps} OTPs → <b>৳${t.reward_bdt.toFixed(2)} BDT</b>`;
  }).join("\n");
  const text = `💎 <b>Claim Bonus Settings (${cfg.tiers.length} Targets)</b>\n\n• <b>Status:</b> ${cfg.enabled ? "🟢 ON" : "🔴 OFF"}${totalPages > 1 ? ` • Page ${curPage + 1}/${totalPages}` : ""}\n${tierTxt}\n\n<i>ইউজারদের শুধু চলতি ১টি টার্গেট দেখাবে (বাকিগুলো হাইড থাকবে)। নতুন টার্গেট যোগ করতে "➕ Add Period" চাপুন:</i>`;
  return { text, kb: ikb(rows) };
}
function adminBonusTierDetailView(walletConfig, idx) {
  const cfg = getClaimBonusConfig(walletConfig);
  const safeIdx = Math.max(0, Math.min(cfg.tiers.length - 1, Number(idx || 0)));
  const t = cfg.tiers[safeIdx];
  const rows = [
    [btn(`🎯 Change OTPs (${t.required_otps})`, { callback_data: `adm_bonus_edit_otp|${safeIdx}`, style: "primary" }), btn(`💰 Change Bonus (৳${t.reward_bdt.toFixed(2)})`, { callback_data: `adm_bonus_edit_bdt|${safeIdx}`, style: "success" })],
    [btn("⚡ Change Both (OTPs + ৳)", { callback_data: `adm_bonus_edit_tier|${safeIdx}`, style: "primary" })],
  ];
  if (cfg.tiers.length > 1) rows.push([btn(`🗑️ Delete Target #${safeIdx + 1}`, { callback_data: `adm_bonus_del_idx|${safeIdx}`, style: "danger" })]);
  rows.push([btn("🔙 Back to All Targets", { callback_data: "adm_bonus_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const text = `💎 <b>Manage ${getBonusTierIcon(safeIdx)} Target #${safeIdx + 1}</b>\n\n🔑 <b>Required OTPs:</b> <b>${t.required_otps}</b>\n💰 <b>Bonus Reward:</b> <b>৳${t.reward_bdt.toFixed(2)} BDT</b>\n\n<i>নিচের বাটন থেকে যা পরিবর্তন করতে চান সেটিতে ট্যাপ করুন:</i>`;
  return { text, kb: ikb(rows) };
}
function getUserBonusTier(user) {
  if (user?.bonus_tier !== undefined && user?.bonus_tier !== null) return Math.max(0, Math.floor(Number(user.bonus_tier)));
  return Number(user?.bonus_claimed_otps || 0) > 0 ? 1 : 0;
}
function canShowClaimBonus(user, walletConfig) {
  const cfg = getClaimBonusConfig(walletConfig);
  return cfg.enabled && cfg.tiers.length > 0;
}
async function formatClaimBonusMessage(db, uid, walletConfig) {
  const cfg = getClaimBonusConfig(walletConfig);
  if (!cfg.enabled) {
    return "💎 <b>Claim Bonus</b>\n\n🔴 <i>Claim Bonus is currently disabled by Admin.</i>";
  }
  const [user, totalOtpsRaw] = await Promise.all([db.getUser(uid), db.getUserTotalOtps(uid)]);
  const totalTiers = cfg.tiers.length;
  const tierIdx = getUserBonusTier(user);
  if (tierIdx >= totalTiers) {
    return "🏆 <b>বর্তমান সব বোনাস টার্গেট সম্পন্ন!</b>\n\nআপনার সব বোনাস ক্লেইম হয়ে গেছে। নতুন টার্গেট যুক্ত হলে আবার এখানেই দেখতে পাবেন!";
  }
  const cur = cfg.tiers[tierIdx];
  const totalOtps = Math.max(0, Number(totalOtpsRaw || 0));
  const pct = Math.min(100, Math.floor((totalOtps / cur.required_otps) * 100));
  const filled = Math.floor(pct / 10);
  const bar = "🟩".repeat(filled) + "⬜".repeat(10 - filled);
  const rem = Math.max(0, cur.required_otps - totalOtps);
  const curSym = getUserCurrency(user, walletConfig);
  const footer = totalOtps >= cur.required_otps
    ? "✅ <i>Target completed! Press Confirm below to claim.</i>"
    : `<i>Receive <b>${rem}</b> more OTP, then press Confirm.</i>`;
  return (
    `<blockquote>💎 <b>Claim Bonus — Target #${tierIdx + 1}</b></blockquote>\n` +
    `────────────────────\n\n` +
    `🔑 <b>OTP Received:</b> <b>${totalOtps}</b>\n` +
    `🎯 <b>Required:</b> <b>${cur.required_otps}</b>\n` +
    `💰 <b>Reward:</b> ${fmtDualCurrency(cur.reward_bdt, curSym, walletConfig)}\n\n` +
    `${bar} <b>${pct}%</b>\n\n` +
    `${footer}`
  );
}
function claimBonusKb(user, walletConfig = {}) {
  const cfg = getClaimBonusConfig(walletConfig);
  if (!cfg.enabled || getUserBonusTier(user) >= cfg.tiers.length) return null;
  return ikb([
    [btn("✅ Confirm", { callback_data: "claim_bonus_confirm", style: "success" })],
    [btn("🔄 Refresh", { callback_data: "refresh_claim_bonus", style: "primary" })],
  ]);
}

function profileViewKb(walletConfig = {}, user = null) {
  const pct = Number(walletConfig?.referral_percent ?? 5);
  const dualOn = isDualCurrencyEnabled(walletConfig);
  const cur = getUserCurrency(user, walletConfig);
  const curLabel = cur === "USD" ? "💱 Currency: 🇺🇸 USD ($)" : "💱 Currency: 🇧🇩 BDT (৳)";
  return ikb([
    [btn("📜 Withdraw History", { callback_data: "my_wd_history|0|profile", style: "primary" }), btn("💰 My Wallet", { callback_data: "refresh_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.wallet, style: "primary" })],
    [btn("📱 Get Number", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.get_number, style: "success" }), btn(`👥 Refer (${pct}%)`, { callback_data: "referral_menu|profile", icon_custom_emoji_id: CUSTOM_EMOJIS.users, style: "success" })],
    [...(dualOn ? [btn(curLabel, { callback_data: "toggle_currency|profile", style: "primary" })] : []), btn("🔄 Refresh Profile", { callback_data: "refresh_profile", icon_custom_emoji_id: CUSTOM_EMOJIS.refresh, style: "primary" })],
  ]);
}

function fnvHash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function resolveOtpGroupPostChatId(walletConfig) {
  const grp = walletConfig?.channel_logs?.otp_group || {};
  return resolveTelegramTargetFromLink(grp.chat_id, grp.channel_url);
}
function isOtpGroupFeedEnabled(walletConfig) {
  const grp = walletConfig?.channel_logs?.otp_group;
  if (!grp) return false;
  if (grp.manually_disabled === true) return false;
  return Boolean(resolveOtpGroupPostChatId(walletConfig));
}
function maskPhoneLast4Only(numStr) {
  const d = String(numStr || "").replace(/[^\d]/g, "");
  if (!d) return "****";
  if (d.length <= 4) return d;
  return "*".repeat(d.length - 4) + d.slice(-4);
}
function maskSmsForGroup(smsBody, displayNum, _dial = "") {
  let s = String(smsBody || "").trim();
  if (!s) return "";
  const maskedNum = maskPhoneLast4Only(displayNum);
  const numDigits = String(displayNum || "").replace(/[^\d]/g, "");
  if (numDigits.length >= 6) {
    s = s.replace(new RegExp(`\\+?${numDigits}`, "g"), maskedNum);
    if (numDigits.length >= 9) {
      s = s.replace(new RegExp(`0?${numDigits.slice(-8)}`, "g"), maskedNum);
    }
  }
  return s.slice(0, 350);
}
async function getBotUrl(tg) {
  if (!globalThis._cachedBotUrl && tg) {
    const me = await tg.getMe().catch(() => null);
    if (me?.ok && me.result?.username) {
      globalThis._cachedBotUrl = `https://t.me/${me.result.username}`;
    }
  }
  return globalThis._cachedBotUrl || "";
}
function formatOtpGroupFeedMessage(platforms, countryCode, svcName, displayNum, _codeStr, _smsBody, earnedRate = null, buyerCur = "BDT", walletConfig = null) {
  const [rawDial, rawExtra] = splitCountryProvider(countryCode);
  const dial = /^\d+$/.test(rawDial) ? rawDial : (() => { const [d] = extractCountryCode(displayNum); return d !== "unknown" ? d : ""; })();
  const hasRealCountryKey = Boolean(countryCode && countryCode !== "unknown");
  const flagKey = (hasRealCountryKey && (resolveCountryIso(countryCode) || resolveCountryFlagEid(countryCode, walletConfig))) ? countryCode : (dial || countryCode);
  const flagHtml = getCountryFlagEmoji(flagKey, walletConfig);
  const customMatch = hasRealCountryKey ? (walletConfig?.custom_countries || []).find((c) => String(c?.code || "") === String(countryCode) || String(c?.code || "") === String(rawDial)) : null;
  let countryTitle = hasRealCountryKey ? getCountryDisplayName(countryCode) : "";
  if (customMatch?.name) {
    const cleanCustom = String(customMatch.name).replace(/^[^\x00-\x7F]+\s*/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
    if (cleanCustom) {
      countryTitle = rawExtra && !cleanCustom.toLowerCase().includes(rawExtra.toLowerCase()) ? `${cleanCustom} ${rawExtra}` : cleanCustom;
    }
  }
  if (!countryTitle || countryTitle === "unknown") {
    countryTitle = dial ? getCountryDisplayName(dial) : "Unknown Country";
  }
  const svcNorm = normalizeServiceName(svcName || "Unknown");
  const fullSvcName = svcNorm || svcName || "OTP";
  const maskedNum = maskPhoneLast4Only(displayNum);
  const earnLine = (earnedRate !== null && earnedRate !== undefined && walletConfig)
    ? `\n${tgEmoji(CUSTOM_EMOJIS.money, "💰")} <b>Earned:</b> +${fmtDualCurrency(earnedRate, buyerCur || "BDT", walletConfig)}`
    : "";
  return (
    `${flagHtml} <b>${escapeHtml(countryTitle)} - ${escapeHtml(fullSvcName)}</b>\n` +
    `📱 <code>${escapeHtml(maskedNum)}</code>${earnLine}`
  );
}
function buildOtpGroupFeedKeyboard(codeStr, botUrl, channelUrl, smsBody = "", displayNum = "") {
  const rows = [];
  const row1 = [];
  if (codeStr && codeStr !== "N/A") {
    row1.push(btn(codeStr, { copy_text: codeStr, icon_custom_emoji_id: CUSTOM_EMOJIS.otp_copy }));
  }
  const maskedSms = smsBody ? maskSmsForGroup(smsBody, displayNum) : "";
  if (maskedSms) {
    row1.push(btn("📋 Full SMS", { copy_text: maskedSms.slice(0, 256), icon_custom_emoji_id: CUSTOM_EMOJIS.clipboard }));
  }
  if (row1.length) rows.push(row1);
  const row2 = [];
  if (botUrl) row2.push(btn("📞 Number", { url: botUrl, icon_custom_emoji_id: CUSTOM_EMOJIS.phone, style: "success" }));
  if (channelUrl) row2.push(btn("✈️ Channel", { url: channelUrl, icon_custom_emoji_id: CUSTOM_EMOJIS.telegram, style: "success" }));
  if (row2.length) rows.push(row2);
  return rows.length ? ikb(rows) : null;
}
async function sendOtpGroupFeed(tg, walletConfig, platforms, countryCode, svcName, displayNum, codeStr, smsBody, _ts, earnedRate = null, buyerCur = "BDT") {
  if (!isOtpGroupFeedEnabled(walletConfig)) return null;
  const grp = walletConfig?.channel_logs?.otp_group || {};
  const targetChatId = resolveOtpGroupPostChatId(walletConfig);
  if (!targetChatId) return null;
  const grpTg = grp.bot_token ? new TelegramAPI(grp.bot_token) : tg;
  const botUrl = await getBotUrl(tg);
  const channelUrl = getMainChannelUrl(walletConfig);
  const msg = formatOtpGroupFeedMessage(platforms, countryCode, svcName, displayNum, codeStr, smsBody, earnedRate, buyerCur, walletConfig);
  const kb = buildOtpGroupFeedKeyboard(codeStr, botUrl, channelUrl, smsBody, displayNum);
  try {
    const res = await grpTg.sendMessage(targetChatId, msg, { disable_web_page_preview: true, ...(kb ? { reply_markup: kb } : {}) });
    globalThis._lastOtpGroupStatus = { ok: Boolean(res?.ok), target: targetChatId, err: res?.ok ? "" : String(res?.description || "Telegram rejected message"), ts: nowTs() };
    return res;
  } catch (e) {
    globalThis._lastOtpGroupStatus = { ok: false, target: targetChatId, err: String(e?.message || e || "Send error"), ts: nowTs() };
    return null;
  }
}

const _keyLocks = globalThis._keyLocks || (globalThis._keyLocks = new Map());
async function withKeyLock(key, fn) {
  const prev = _keyLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((res) => { release = res; });
  const tail = prev.then(() => next).catch(() => {});
  _keyLocks.set(key, tail);
  try {
    await prev.catch(() => {});
    return await fn();
  } finally {
    release();
    if (_keyLocks.get(key) === tail) _keyLocks.delete(key);
  }
}

function triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx = null, durationMs = 27000, intervalMs = 2000) {
  if (!ctx?.waitUntil || !db?.d1 || !tg) return;
  const cfg = walletConfig?.otp_inbox_api || {};
  if (!cfg.enabled) return;
  const hasEnabledApi = (cfg.apis || []).some((a) => a && a.enabled && a.url);
  if (!hasEnabledApi) return;

  const st = globalThis._otpWatchState || (globalThis._otpWatchState = { running: false, until: 0 });
  const targetUntil = Date.now() + Math.max(5000, Math.min(27000, Number(durationMs || 27000)));
  if (targetUntil > st.until) st.until = targetUntil;
  if (st.running) return;

  st.running = true;
  const cfgMs = Number(cfg.poll_seconds || 0) > 0 && Number(cfg.poll_seconds) <= 5 ? Number(cfg.poll_seconds) * 1000 : intervalMs;
  const stepMs = Math.max(1800, Math.min(3000, cfgMs || 2000));
  ctx.waitUntil((async () => {
    try {
      const watchDb = new BotDB(db.d1);
      watchDb._cache.set("wallet_config", walletConfig);
      watchDb._cache.set("platforms", platforms);
      while (Date.now() + 500 < st.until) {
        await new Promise((r) => setTimeout(r, stepMs));
        if (Date.now() >= st.until) break;
        const active = await watchDb.getActiveSoldLast4Set(nowTs(), true).catch(() => null);
        if (!active || active.size === 0) break;
        const nowSec = nowTs();
        const stateMem = globalThis._apiStateMem;
        const anyReady = (cfg.apis || []).some((a) => {
          if (!a?.enabled || !a?.url) return false;
          const cached = stateMem?.get(a.id);
          return !cached || (cached.cdUntil || 0) <= nowSec;
        });
        if (!anyReady) break;
        await pollOtpInboxApis(watchDb, tg, walletConfig, platforms, false, null, ctx).catch(() => 0);
      }
    } finally {
      st.running = false;
    }
  })());
}
async function backgroundPiggybackOtpPoll(db, tg, walletConfig, platforms, ctx = null) {
  try {
    globalThis._lastAnyPollMs = Date.now();
    const active = await db.getActiveSoldLast4Set(nowTs(), false).catch(() => null);
    if (!active || active.size === 0) return;
    await pollOtpInboxApis(db, tg, walletConfig, platforms, false, null, ctx).catch(() => 0);
    triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx, 27000, 2000);
  } catch {}
}

async function deliverVerifiedOtp(db, tg, walletConfig, platforms, number, service, otpCode, smsBody = "", eventTag = "", ctx = null) {
  const rawInput = String(number || "").trim();
  const cleanNum = rawInput.replace(/[^\d]/g, "");
  if (!cleanNum) return false;
  const codeStr = String(otpCode || "N/A").trim() || "N/A", now = nowTs();
  const rawMatches = await db.findActiveSoldByCandidates([cleanNum, `+${cleanNum}`], now, rawInput);
  const hasMaskIn = /[*xX#]/.test(rawInput);
  const matches = rawMatches.filter((r) => {
    if (String(r.clean_number || "") === cleanNum) return true;
    if (hasMaskIn || cleanNum.length < 7) return true;
    const [mDial] = splitCountryProvider(r.country || "");
    if (/^\d+$/.test(mDial) && !cleanNum.startsWith(mDial)) {
      const [inDial] = extractCountryCode(cleanNum);
      if (inDial !== "unknown" && inDial !== mDial) return false;
    }
    return true;
  });
  const normInSvc = service && service !== "Unknown" ? normalizeServiceName(service) : "";
  const exactSvcMatch = normInSvc ? matches.find((r) => normalizeServiceName(r.service) === normInSvc) : null;
  const knownPlatSet = new Set([...Object.keys(platforms || {}), ...Object.values(SERVICE_NORM_MAP)].map((s) => s.toLowerCase()));
  const isKnownIncomingSvc = normInSvc && knownPlatSet.has(normInSvc.toLowerCase());
  // Only fall back across services if incoming service is generic/unknown (e.g. "Verify"/"SMS"), never route a known Facebook OTP to a WhatsApp holder
  const matched = exactSvcMatch || (!isKnownIncomingSvc ? matches[0] : matches.find((r) => String(r.clean_number || "") === cleanNum && (!r.service || r.service === "Unknown")) || null);
  const doFilter = Boolean(walletConfig.number_filter?.enabled && cleanNum.length >= 7 && cleanNum !== codeStr);

  if (!matched) {
    const missLockKey = `otp_miss_lock|${cleanNum}|${codeStr}|${fnvHash(smsBody)}`;
    const missLockRes = await db.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)").bind(missLockKey, now).run().catch(() => null);
    if ((missLockRes?.meta?.changes || 0) === 1) {
      let missUid = "No User", missReasonTag = "ext";
      if (matches.length > 0 && matches[0]?.user_id) {
        missUid = String(matches[0].user_id);
        missReasonTag = `svc:${String(matches[0].service || "?")}`;
      } else {
        const histMatches = await db.findActiveSoldByCandidates([cleanNum, `+${cleanNum}`], now, rawInput, true).catch(() => []);
        if (histMatches.length > 0 && histMatches[0]?.user_id) {
          missUid = String(histMatches[0].user_id);
          missReasonTag = `exp:${String(histMatches[0].service || "?")}`;
        }
      }
      const [cc] = extractCountryCode(cleanNum);
      const missOps = [db.addOtpEvent({ ts: now, country: cc, service, user_id: missUid, inbox: 0, number: cleanNum, code: codeStr, sms: smsBody, lang: missReasonTag })];
      if (doFilter) {
        missOps.push(db.addFilteredNumber({ clean: cleanNum, number: cleanNum, ts: now, service, country: "", code: codeStr }));
        missOps.push(db.removeNumbersByCleanList(new Set([cleanNum])));
      }
      const missP = Promise.all(missOps).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(missP); else await missP;
    }
    return false;
  }

  const buyerId = matched.user_id, displayNum = (matched.number || cleanNum).replace(/^\+/, "");
  const cleanTag = String(eventTag || "").trim();
  const rowSig = `${cleanTag}|${codeStr}|${fnvHash(smsBody)}`;
  const lockKey = `otp_lock|${buyerId}|${displayNum}|${rowSig}`;
  const lockRes = await db.d1.prepare("INSERT OR IGNORE INTO seen_api_msgs (msg_key, ts) VALUES (?, ?)").bind(lockKey, now).run();
  if ((lockRes?.meta?.changes || 0) === 0) return false;

  const countryCode = matched.country && matched.country !== "unknown" ? matched.country : extractCountryCode(displayNum)[0];
  const svcName = matched.service && matched.service !== "Unknown" ? matched.service : service;

  const lockOut = await withKeyLock(`u:${buyerId}`, async () => {
    const userData = await db.getFreshUser(buyerId);
    const rate = getRewardRate(walletConfig, svcName, countryCode, userData);
    if (userData) {
      if (!userData.otps || Array.isArray(userData.otps)) userData.otps = {};
      const ex = userData.otps[displayNum];
      const prevEvents = Array.isArray(ex?.events) ? [...ex.events] : [];
      if (prevEvents.includes(rowSig)) return { dup: true };
      if (ex && ex.code === codeStr && ex.sms === smsBody && !cleanTag && (now - Number(ex.time || 0)) < 15) return { dup: true };

      const prevCodes = Array.isArray(ex?.codes) ? [...ex.codes] : (ex?.code && ex.code !== "N/A" ? [ex.code] : []);
      if (codeStr !== "N/A" && !prevCodes.includes(codeStr)) prevCodes.push(codeStr);
      prevEvents.push(rowSig);
      userData.otps[displayNum] = {
        code: codeStr,
        sms: smsBody,
        time: now,
        codes: prevCodes.slice(-30),
        events: prevEvents.slice(-40),
      };
      userData.balance = Number(((userData.balance || 0) + rate).toFixed(4));
    }

    const [dial] = splitCountryProvider(countryCode);
    const buyerCur = getUserCurrency(userData, walletConfig);
    const otpMsg = `${getCountryFlagEmoji(dial)} <b>${getCountryDisplayName(countryCode)} - ${escapeHtml(svcName)}</b>\n📱 <code>${displayNum}</code>\n${tgEmoji(CUSTOM_EMOJIS.money, "💰")} <b>Earned:</b> +${fmtDualCurrency(rate, buyerCur, walletConfig)}`;
    const btns = [];
    if (codeStr !== "N/A") btns.push(btn(codeStr, { copy_text: codeStr, icon_custom_emoji_id: CUSTOM_EMOJIS.otp_copy }));
    if (smsBody) btns.push(btn("📋 Full SMS", { copy_text: smsBody.slice(0, 256), icon_custom_emoji_id: CUSTOM_EMOJIS.clipboard }));

    const immediateOps = [tg.sendMessage(buyerId, otpMsg, { reply_markup: btns.length ? ikb([btns]) : null }).catch(() => {})];
    if (userData) immediateOps.push(db.saveUser(buyerId, userData));
    await Promise.all(immediateOps);
    return { dup: false, rate, buyerCur, hasUser: Boolean(userData), referredBy: userData?.referred_by || null };
  });

  if (lockOut?.dup) return false;
  const rate = lockOut.rate, buyerCur = lockOut.buyerCur || "BDT", referredBy = lockOut.referredBy;

  const bgWork = (async () => {
    const bgTasks = [
      db.addOtpEvent({ ts: now, country: countryCode, service: svcName, user_id: buyerId, inbox: 1, number: displayNum, code: codeStr, sms: smsBody, duplicate: false }),
      sendOtpGroupFeed(tg, walletConfig, platforms, countryCode, svcName, displayNum, codeStr, smsBody, now, rate, buyerCur),
    ];
    if (lockOut.hasUser) {
      bgTasks.push(withKeyLock("leaderboard", async () => {
        let lb = await db.getLeaderboard();
        const ck = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        const yKey = new Date((now + 6 * 3600 - 86400) * 1000).toISOString().slice(0, 10);
        if (lb.settings?.enabled !== false && lb.last_payout_day !== yKey) {
          await checkAndAutoPayoutLeaderboard(db, tg).catch(() => false);
          lb = await db.getFreshLeaderboard();
        }
        if (!lb.daily_stats[ck]) lb.daily_stats[ck] = {};
        lb.daily_stats[ck][String(buyerId)] = (lb.daily_stats[ck][String(buyerId)] || 0) + 1;
        if (!lb.daily_payouts) lb.daily_payouts = {};
        lb.daily_payouts[ck] = Number((Number(lb.daily_payouts[ck] || 0) + rate).toFixed(4));
        if (!lb.daily_service_payouts) lb.daily_service_payouts = {};
        if (!lb.daily_service_payouts[ck]) lb.daily_service_payouts[ck] = {};
        const prevSvc = lb.daily_service_payouts[ck][svcName] || { otps: 0, payout: 0 };
        lb.daily_service_payouts[ck][svcName] = { otps: Number(prevSvc.otps || 0) + 1, payout: Number((Number(prevSvc.payout || 0) + rate).toFixed(4)) };
        const lbCfg = getLeaderboardConfig(lb);
        const isManualPoolToday = String(lb.settings?.pool_set_day || "") === ck && Number(lb.settings?.bonus_pool || 0) > 0 && lb.settings?.pool_source === "manual";
        if (!isManualPoolToday) {
          if ((lb.settings?.pool_set_day && lb.settings.pool_set_day !== ck) || (lb.settings?.pool_set_day === ck && lb.settings?.pool_source !== "manual") || (lb.settings?.auto_live_day && lb.settings.auto_live_day !== ck)) {
            lb.settings.bonus_pool = 0;
            lb.settings.pool_set_day = "";
            lb.settings.auto_live_day = "";
            delete lb.settings.pool_source;
          }
          if (lbCfg.enabled && lbCfg.auto_pool_enabled && lbCfg.auto_pool_percent > 0) {
            const bdDt = new Date((now + 6 * 3600) * 1000);
            const nowBdMins = bdDt.getUTCHours() * 60 + bdDt.getUTCMinutes();
            const [lh, lm] = lbCfg.auto_live_time.split(":").map(Number);
            if (nowBdMins >= (lh * 60 + lm)) {
              lb.settings.bonus_pool = calcAutoPoolShare(lb.daily_payouts[ck], lbCfg.auto_pool_percent);
              lb.settings.auto_live_day = ck;
            } else {
              lb.settings.bonus_pool = 0;
              lb.settings.auto_live_day = "";
            }
          }
        }
        await db.saveLeaderboard(lb);
      }).catch(() => {}));
    }
    if (referredBy && String(referredBy) !== String(buyerId)) {
      const comm = Number((rate * (Number(walletConfig.referral_percent ?? 5) / 100)).toFixed(4));
      if (comm > 0) {
        bgTasks.push(withKeyLock(`u:${referredBy}`, async () => {
          const refU = await db.getFreshUser(referredBy);
          if (refU) {
            refU.balance = Number(((refU.balance || 0) + comm).toFixed(4));
            refU.referral_earnings = Number(((refU.referral_earnings || 0) + comm).toFixed(4));
            await db.saveUser(referredBy, refU);
          }
        }).catch(() => {}));
      }
    }
    if (doFilter) {
      bgTasks.push(db.addFilteredNumber({ clean: cleanNum, number: cleanNum, ts: now, service, country: matched?.country || "", code: codeStr }));
      bgTasks.push(db.removeNumbersByCleanList(new Set([cleanNum])));
    }
    await Promise.all(bgTasks).catch(() => {});
    globalThis._trafficApiCache = null;
    globalThis._lbBoardCache = null;
    globalThis._lbApiCacheMap = null;
  })();

  if (ctx?.waitUntil) ctx.waitUntil(bgWork);
  else await bgWork;
  return true;
}

async function pollOtpInboxApis(db, tg, walletConfig, platforms, force = false, debugLogs = null, ctx = null) {
  const cfg = walletConfig.otp_inbox_api || {};
  if (!force && !cfg.enabled) return 0;
  const apis = cfg.apis || [];
  if (!apis.length) return 0;
  const now = nowTs(), nowMs = Date.now();
  globalThis._lastAnyPollMs = nowMs;
  const activeLast4 = await db.getActiveSoldLast4Set(now, Boolean(force || debugLogs));
  if (!force && !debugLogs && activeLast4.size === 0) return 0;
  if (!globalThis._cachedBotUrl && tg) getBotUrl(tg).catch(() => {});
  let total = 0;
  const lastMemMs = globalThis._apiLastPollMs || (globalThis._apiLastPollMs = new Map());
  const stateMem = globalThis._apiStateMem || (globalThis._apiStateMem = new Map());

  await Promise.all(apis.map(async (api) => {
    if (!api.enabled || !api.url) {
      if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name || "API")}:</b> Disabled or missing URL`);
      return;
    }
    const cdKey = `api_cd|${api.id}`, slowKey = `api_slow|${api.id}`;
    try {
      const memLastMs = lastMemMs.get(api.id) || 0;
      if (!debugLogs && force && memLastMs && (nowMs - memLastMs) < 1500) return;
      let st = stateMem.get(api.id);
      if (!st || (nowMs - st.fetchedAt > 15000)) {
        const { results: stateRows } = await db.d1.prepare("SELECT msg_key, ts FROM seen_api_msgs WHERE msg_key IN (?, ?)").bind(cdKey, slowKey).all();
        const stMap = {};
        for (const r of stateRows || []) stMap[r.msg_key] = Number(r.ts || 0);
        st = { cdUntil: stMap[cdKey] || 0, slowUntil: stMap[slowKey] || 0, fetchedAt: nowMs };
        stateMem.set(api.id, st);
      }
      const cdUntil = st.cdUntil || 0, slowUntil = st.slowUntil || 0;
      if (cdUntil > now) {
        if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> ⏳ Cooldown active (${cdUntil - now}s left to clear HTTP 429)`);
        return;
      }
      if (!debugLogs && !force && slowUntil > now && memLastMs && (nowMs - memLastMs) < 8000) return;
      lastMemMs.set(api.id, nowMs);

      let url = api.url;
      const headers = {
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      };
      if (api.scheme === "bearer" && api.token) headers.Authorization = `Bearer ${api.token}`;
      else if (api.token && !url.includes("token=")) url += (url.includes("?") ? "&" : "?") + `token=${encodeURIComponent(api.token)}`;
      if (!url.includes("records=") && api.scheme !== "bearer") url += (url.includes("?") ? "&" : "?") + "records=200";
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutMs = (force && !debugLogs) ? 4500 : 8000;
      const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
      let res;
      try {
        res = await fetch(url, { headers, ...(ac ? { signal: ac.signal } : {}) });
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (res.status === 429) {
        const raRaw = parseInt(res.headers.get("retry-after") || "0", 10);
        const waitSec = (!isNaN(raRaw) && raRaw > 0) ? Math.min(45, Math.max(10, raRaw)) : 15;
        const nextCd = now + waitSec, nextSlow = now + 60;
        stateMem.set(api.id, { cdUntil: nextCd, slowUntil: nextSlow, fetchedAt: nowMs });
        await db.d1.batch([
          db.d1.prepare("INSERT INTO seen_api_msgs (msg_key, ts) VALUES (?, ?) ON CONFLICT(msg_key) DO UPDATE SET ts=excluded.ts").bind(cdKey, nextCd),
          db.d1.prepare("INSERT INTO seen_api_msgs (msg_key, ts) VALUES (?, ?) ON CONFLICT(msg_key) DO UPDATE SET ts=excluded.ts").bind(slowKey, nextSlow),
        ]);
        globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: HTTP 429 (${waitSec}s cooldown)` };
        if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> HTTP 429 (Auto-cooldown ${waitSec}s &amp; 8s pacing for 60s)`);
        return;
      }
      if (!res.ok) {
        const errSnip = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 60);
        if (!debugLogs && (res.status === 403 || res.status >= 500)) {
          const nextCd = now + 15;
          stateMem.set(api.id, { cdUntil: nextCd, slowUntil, fetchedAt: nowMs });
          await db.d1.prepare("INSERT INTO seen_api_msgs (msg_key, ts) VALUES (?, ?) ON CONFLICT(msg_key) DO UPDATE SET ts=excluded.ts").bind(cdKey, nextCd).run();
        }
        globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: HTTP ${res.status}` };
        if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> HTTP ${res.status}${errSnip ? ` (<code>${escapeHtml(errSnip)}</code>)` : ""}`);
        return;
      }
      if (st.slowUntil > now || st.cdUntil > now) {
        stateMem.set(api.id, { cdUntil: 0, slowUntil: 0, fetchedAt: nowMs });
        const clrP = db.d1.prepare("DELETE FROM seen_api_msgs WHERE msg_key IN (?, ?)").bind(cdKey, slowKey).run().catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(clrP); else await clrP;
      }
      const rawTxt = await res.text();
      let data = null;
      try { data = JSON.parse(rawTxt); } catch {}
      if (!data) {
        globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: Non-JSON response` };
        if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> Non-JSON response: <code>${escapeHtml(rawTxt.slice(0, 100))}</code>`);
        return;
      }
      if (data?.status === "error") {
        globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: API Error (${data.msg || "error"})` };
        if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> API Error: <code>${escapeHtml(data.msg || JSON.stringify(data))}</code>`);
        return;
      }
      const rows = Array.isArray(data) ? data : data?.data || data?.records || data?.messages || data?.aaData || data?.rows || data?.result || data?.list || data?.sms || data?.logs || [];
      const isPhoneCol = (v) => {
        const s = String(v || "").trim();
        if (!s || /^\d{4}-\d{2}-\d{2}/.test(s)) return false;
        const d = s.replace(/[^\d]/g, "");
        return (d.length >= 6 && d.length <= 16 && !/[a-zA-Z]{3,}/.test(s)) || /(\d{2,}[*xX#]{2,}\d{2,}|[*xX#]{2,}\d{3,})/.test(s);
      };
      const extractRowFields = (r) => {
        let num = "", svc = "Unknown", sms = "", dt = "", rowId = "";
        if (Array.isArray(r)) {
          if (r.length === 4 && isPhoneCol(r[1]) && !/^\d{4}-\d{2}-\d{2}/.test(String(r[0] || ""))) {
            svc = String(r[0] || "Unknown");
            num = String(r[1] || "");
            sms = String(r[2] || "");
            dt = String(r[3] || "");
          } else if (r.length === 4 && isPhoneCol(r[1])) {
            dt = String(r[0] || "");
            num = String(r[1] || "");
            svc = String(r[2] || "Unknown");
            sms = String(r[3] || "");
          } else if (r.length === 3 && isPhoneCol(r[0])) {
            num = String(r[0] || "");
            svc = String(r[1] || "Unknown");
            sms = String(r[2] || "");
          } else {
            dt = String(r[0] || "");
            const pIdx = isPhoneCol(r[2]) ? 2 : (isPhoneCol(r[1]) ? 1 : (isPhoneCol(r[3]) ? 3 : -1));
            num = pIdx >= 0 ? String(r[pIdx] || "") : String(r[2] || r[1] || "");
            svc = pIdx === 1 ? String(r[2] || "Unknown") : String(r[3] || r[1] || "Unknown");
            sms = String(r[r.length - 1] || r[4] || "");
          }
        } else if (r && typeof r === "object") {
          num = String(r.num || r.number || r.phone || r.did || r.recipient || r.to || r.msisdn || r.tel || r.mobile || "");
          svc = String(r.cli || r.service || r.app || r.sender || r.from || "Unknown");
          sms = String(r.message || r.sms || r.text || r.msg || r.body || r.content || r.otp_text || "");
          dt = String(r.dt || r.time || r.date || r.created_at || "");
          rowId = String(r.id || r.msg_id || r.uid || "");
        }
        return { num, svc, sms, dt, rowId };
      };
      const rawParsed = [];
      for (const r of rows) {
        const f = extractRowFields(r);
        if (!f.num || !f.sms) continue;
        const clean = f.num.replace(/[^\d]/g, "");
        const extractedCode = extractOtpCode(f.sms, [clean]) || "N/A";
        const baseTag = f.dt ? (f.rowId ? `${f.dt}#${f.rowId}` : f.dt) : f.rowId;
        rawParsed.push({ ...f, clean, extractedCode, baseTag, baseHash: fnvHash(f.sms) });
      }
      const toEpochMs = (s) => {
        const str = String(s || "").trim();
        if (!str) return 0;
        const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(str);
        if (m) return Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4] || "00:00:00"}`) || 0;
        return Date.parse(str.replace(" ", "T")) || 0;
      };
      const firstMs = toEpochMs(rawParsed[0]?.dt);
      const lastMs = toEpochMs(rawParsed[rawParsed.length - 1]?.dt);
      const isOldestFirst = rawParsed.length >= 2 && firstMs > 0 && lastMs > 0 && firstMs < lastMs;
      const orderedOldFirst = isOldestFirst ? rawParsed : [...rawParsed].reverse();
      const occCounts = new Map();
      const parsedDesc = [];
      for (const item of orderedOldFirst) {
        const sig = `${item.clean}|${item.baseTag}|${item.extractedCode}|${item.baseHash}`;
        const occ = (occCounts.get(sig) || 0) + 1;
        occCounts.set(sig, occ);
        const eventTag = item.baseTag ? (occ > 1 ? `${item.baseTag}#occ${occ}` : item.baseTag) : `#occ${occ}`;
        const key = `${api.id}|${sig}${occ > 1 ? `#${occ}` : ""}`;
        parsedDesc.push({ ...item, eventTag, key });
      }
      const parsed = isOldestFirst ? [...parsedDesc].reverse() : parsedDesc.reverse();
      const sampleInfo = parsed.length && debugLogs
        ? ` | Top: <code>${escapeHtml(parsed[0].num)}</code> [${escapeHtml(parsed[0].svc)}]`
        : (rows.length && debugLogs ? ` | Unparsed raw row[0]` : "");
      const candMatches = parsed.filter((p) => {
        const rawN = String(p.num || "");
        if (/[*xX#]/.test(rawN)) {
          const m = rawN.replace(/^\+/, "").match(/(\d+)$/);
          const sfx = m ? m[1] : "";
          return sfx.length >= 4 ? activeLast4.has(sfx.slice(-4)) : true;
        }
        return p.clean.length >= 4 && activeLast4.has(p.clean.slice(-4));
      });
      const seenSet = candMatches.length ? await db.getSeenApiKeysSet(candMatches.map((p) => p.key)) : new Set();
      const toDeliver = candMatches.filter((p) => !seenSet.has(p.key));
      const deliveredKeys = [];
      let apiDelivered = 0;
      if (toDeliver.length) {
        const byNum = new Map();
        for (const p of [...toDeliver].reverse()) {
          const k = p.clean || p.num;
          if (!byNum.has(k)) byNum.set(k, []);
          byNum.get(k).push(p);
        }
        const numGroups = [...byNum.values()];
        for (let i = 0; i < numGroups.length; i += 8) {
          await Promise.all(numGroups.slice(i, i + 8).map(async (grp) => {
            for (const p of grp) {
              try {
                if (await deliverVerifiedOtp(db, tg, walletConfig, platforms, p.num, normalizeServiceName(p.svc), p.extractedCode, p.sms, p.eventTag, ctx)) {
                  total++;
                  apiDelivered++;
                }
                deliveredKeys.push(p.key);
              } catch {}
            }
          }));
        }
      }
      if (deliveredKeys.length) {
        if (!globalThis._seenApiMem) globalThis._seenApiMem = new Set();
        for (const k of deliveredKeys) globalThis._seenApiMem.add(k);
        const markP = db.markApiMsgSeenBatch(deliveredKeys).catch(() => {});
        if (ctx?.waitUntil && !debugLogs) ctx.waitUntil(markP);
        else await markP;
      }
      globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: OK (Rows:${rows.length}, Parsed:${parsed.length}, NewMatch:${toDeliver.length}, Sent:${apiDelivered})` };
      if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> OK | Rows: ${rows.length} | Parsed: ${parsed.length} | ActiveNums: ${activeLast4.size} | NewMatch: ${toDeliver.length} | Delivered: ${apiDelivered}${sampleInfo}`);
    } catch (e) {
      globalThis._lastOtpPollDiag = { ts: now, active: activeLast4.size, msg: `${api.name}: ${e?.message || "Error"}` };
      if (debugLogs) debugLogs.push(`• <b>${escapeHtml(api.name)}:</b> Error: <code>${escapeHtml(e?.message || String(e))}</code>`);
    }
  }));
  return total;
}

async function deliverToAllUsers(db, tg, sendOneFn, adminChatId = null, reportTitle = "Notification") {
  const ids = await db.getAllUserIds();
  let sent = 0;
  for (let i = 0; i < ids.length; i += 25) {
    await Promise.all(ids.slice(i, i + 25).map(async (id) => {
      try {
        const res = await sendOneFn(id);
        if (res?.ok) sent++;
      } catch {}
    }));
  }
  if (adminChatId) {
    await tg.sendMessage(adminChatId, `✅ <b>${reportTitle} Delivered!</b>\n👥 Sent to <b>${sent}/${ids.length}</b> users.`).catch(() => {});
  }
  return { sent, total: ids.length };
}
async function notifyAllUsersNewStock(db, tg, walletConfig, platforms, service, grouped, addedCount, adminChatId = null) {
  if (!addedCount || walletConfig?.stock_notify_enabled === false) return { sent: 0, total: 0 };
  const svcIcon = getPlatformEmojiHtml(service, platforms);
  const cEntries = Object.entries(grouped || {}).filter(([, l]) => Array.isArray(l) && l.length > 0).sort((a, b) => b[1].length - a[1].length);
  const cLines = cEntries.slice(0, 8).map(([ck, list]) => {
    const [dial] = splitCountryProvider(ck);
    return `• ${getCountryFlagEmoji(dial)} ${escapeHtml(getCountryDisplayName(ck))} — <b>${list.length}</b> pcs`;
  });
  if (cEntries.length > 8) cLines.push(`• <i>...and ${cEntries.length - 8} more countries</i>`);
  const notifHtml = `🔔 <b>New Numbers Stock Added!</b>\n\n${svcIcon} <b>Service:</b> ${escapeHtml(service)}\n📦 <b>Added:</b> <b>${addedCount}</b> numbers\n\n🌍 <b>Countries:</b>\n${cLines.join("\n")}\n\n⚡ <i>Tap below to get your number right now!</i>`;
  const kb = ikb([
    [btn(`📱 Get ${service} Number`, { callback_data: `svc|${service}`, style: "success" })],
    [btn("📱 All Services", { callback_data: "get_number", style: "primary" })],
  ]);
  return deliverToAllUsers(
    db,
    tg,
    (id) => tg.sendMessage(id, notifHtml, { reply_markup: kb }),
    adminChatId,
    `🔔 Stock Alert (${escapeHtml(service)} +${addedCount})`
  );
}
function buildServiceRateDetailView(svc, walletConfig, platforms) {
  const matched = findMatchedServiceRateObj(walletConfig, svc) || { global: 0.5, country: {} };
  const globalRate = Number(matched?.global ?? 0.5);
  const cEntries = Object.entries(matched?.country || {});
  const rows = [
    [btn(`✏️ Set Global Rate (৳${globalRate.toFixed(2)})`, { callback_data: `adm_rate_g|${svc}`, style: "primary" })],
    [btn("🌍 Add / Set Country Rate", { callback_data: `adm_rate_pc|${svc}`, style: "success" })],
  ];
  for (const [ck, rv] of cEntries) {
    const cLabel = getCountryButtonLabel(ck);
    rows.push([
      btn(`${cLabel}: ৳${Number(rv).toFixed(2)}`, { callback_data: `adm_re|${svc}|${ck}`.slice(0, 64), style: "primary" }),
      btn("🗑️ Reset", { callback_data: `adm_rr|${svc}|${ck}`.slice(0, 64), style: "danger" }),
    ]);
  }
  rows.push([btn("🔙 Back", { callback_data: "adm_rate_settings", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  const cText = cEntries.length
    ? cEntries.map(([ck, rv]) => `• <b>${escapeHtml(getCountryButtonLabel(ck))}:</b> <code>৳${Number(rv).toFixed(2)}</code>`).join("\n")
    : "<i>কোনো আলাদা কান্ট্রি রেট সেট করা নেই (সব দেশে Global রেট প্রযোজ্য)।</i>";
  const text = `💵 <b>${getDefaultServiceNormalIcon(svc, platforms)} ${escapeHtml(svc)} Reward Rates</b>\n\n• <b>Service Global Rate:</b> <code>৳${globalRate.toFixed(2)} BDT</code>\n\n<b>🌍 Custom Country Rates (${cEntries.length}):</b>\n${cText}`;
  return { text, kb: ikb(rows) };
}
async function sendAddNumbersUploadPrompt(tg, chatId, walletConfig, svc, ccode, prov = "", showExtraBtn = false, prefixNote = "") {
  const isAuto = !ccode || ccode === "AUTO";
  const cLabel = isAuto ? "Auto-Detect" : getCountryButtonLabel(makeCountryProviderKey(ccode, prov));
  const snTxt = walletConfig.stock_notify_enabled !== false ? "ON ✅ (সব ইউজারের কাছে যাবে)" : "OFF ❌";
  const rateInfo = !isAuto ? getCountryRateInfo(walletConfig, svc, ccode) : null;
  const rateLine = rateInfo
    ? `\n💰 <b>Reward Rate:</b> <code>৳${rateInfo.rate.toFixed(2)} BDT</code> ${rateInfo.isCustom ? "(Country Custom ✅)" : "(Service Default)"}`
    : "";
  const [baseExtraCode] = splitCountryProvider(ccode);
  const backExtraCb = !isAuto && baseExtraCode && `adm_extra_back|${baseExtraCode}`.length <= 64 ? `adm_extra_back|${baseExtraCode}` : "adm_extra_back";
  const btns = [];
  if (!isAuto) btns.push([btn(`💰 Set Country Rate (৳${rateInfo.rate.toFixed(2)})`, { callback_data: `adm_cr|${svc}|${ccode}`.slice(0, 64), style: "success" })]);
  if (showExtraBtn) btns.push([btn("🏷️ Change Extra", { callback_data: backExtraCb, style: "primary" })]);
  const msg = `${prefixNote ? `${prefixNote}\n\n` : ""}📤 Upload <b>.xlsx / .csv / .txt</b> or paste numbers for <b>${escapeHtml(svc)}</b> [<b>${escapeHtml(cLabel)}</b>]:${rateLine}\n🔔 <b>Auto Notify Users:</b> ${snTxt}\nSend /cancel to abort.`;
  await tg.sendMessage(chatId, msg, btns.length ? { reply_markup: ikb(btns) } : {});
}
async function handleAddedNumbersComplete(db, tg, chatId, uid, u, walletConfig, platforms, service, grouped, added, ctx = null) {
  u.pending_action = null;
  await db.saveUser(uid, u);
  globalThis._trafficApiCache = null;
  const snOn = walletConfig?.stock_notify_enabled !== false;
  let notifyNote = "OFF (disabled)";
  if (added > 0 && snOn) {
    if (ctx?.waitUntil) {
      ctx.waitUntil(notifyAllUsersNewStock(db, tg, walletConfig, platforms, service, grouped, added, chatId));
      notifyNote = "Sending to all users... 🔔";
    } else {
      const r = await notifyAllUsersNewStock(db, tg, walletConfig, platforms, service, grouped, added);
      notifyNote = `Sent to ${r.sent}/${r.total} users ✅`;
    }
  } else if (added === 0) {
    notifyNote = "Skipped (0 added)";
  }
  const hasMv = Boolean(getMethodVideoEntry(walletConfig, service));
  const cKeys = Object.keys(grouped || {});
  const singleC = cKeys.length === 1 ? cKeys[0] : "";
  const rateInfo = singleC ? getCountryRateInfo(walletConfig, service, singleC) : null;
  const rateLine = rateInfo
    ? `\n💰 <b>Reward Rate (${escapeHtml(getCountryButtonLabel(singleC))}):</b> <code>৳${rateInfo.rate.toFixed(2)} BDT</code> ${rateInfo.isCustom ? "(Country Custom ✅)" : "(Service Default)"}`
    : "";
  const rows = [];
  if (singleC) rows.push([btn(`💰 Change Rate (${getCountryButtonLabel(singleC)}: ৳${rateInfo.rate.toFixed(2)})`, { callback_data: `adm_cr|${service}|${singleC}`.slice(0, 64), style: "success" })]);
  rows.push([btn(`📹 ${hasMv ? "Change" : "Add"} ${service} Method Video`, { callback_data: `adm_mv_set|${service}`, style: "primary" })]);
  rows.push([btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
  await tg.sendMessage(chatId, `✅ Added <b>${added}</b> numbers to <b>${escapeHtml(service)}</b>!${rateLine}\n📹 <b>Method Video:</b> ${hasMv ? "✅ Set" : "<i>Not Set (Optional)</i>"}\n🔔 <b>User Notification:</b> ${notifyNote}`, {
    reply_markup: ikb(rows),
  });
}
async function ensureAdminUserRecord(db, uid, from = {}) {
  let u = await db.getUser(uid);
  if (!u) {
    const name = [from?.first_name, from?.last_name].filter(Boolean).join(" ") || from?.username || `Admin_${uid}`;
    u = { uid: String(uid), name, username: from?.username || "", joined: nowTs(), last_seen: nowTs(), balance: 0, referred_by: null, referral_count: 0, referral_earnings: 0, referred_users: [], service: "Facebook", country: "", pending_action: null, wallets: {}, otps: {}, auto_withdraw_history: {} };
    await db.saveUser(uid, u);
  }
  return u;
}
async function processUploadedNumbers(db, tg, chatId, uid, u, walletConfig, platforms, pa, parsed, ctx = null) {
  if (!parsed?.length) {
    await tg.sendMessage(chatId, "⚠️ <b>কোনো বৈধ নাম্বার পাওয়া যায়নি!</b>\n\nফাইল (<code>.xlsx</code> / <code>.csv</code> / <code>.txt</code>) বা টেক্সটে প্রতি লাইনে কমপক্ষে ৫ ডিজিটের নাম্বার থাকতে হবে।\nআবার পাঠান অথবা /cancel করুন।");
    return;
  }
  let filteredSet = new Set();
  if (walletConfig.number_filter?.enabled) {
    filteredSet = await db.getFilteredNumbersSet(parsed.map((n) => String(n || "").replace(/[^\d]/g, "")));
  }
  const grouped = {};
  let added = 0, skippedFiltered = 0;
  for (const n of parsed) {
    const cl = String(n || "").replace(/[^\d]/g, "");
    if (filteredSet.has(cl)) { skippedFiltered++; continue; }
    const cc = pa.country && pa.country !== "AUTO" ? pa.country : extractCountryCode(n)[0];
    const ck = String(cc || "").includes("#") ? String(cc) : makeCountryProviderKey(cc, pa.provider || "");
    if (!grouped[ck]) grouped[ck] = [];
    grouped[ck].push(n);
  }
  added = await db.addNumbersGrouped(pa.service, grouped);
  if (added === 0 && skippedFiltered > 0) {
    u.pending_action = null;
    await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `⚠️ <b>0 numbers added!</b>\n\nমোট <b>${skippedFiltered}</b>টি নাম্বারই <b>Number Filter</b>-এ (আগে ব্যবহৃত) থাকায় স্কিপ করা হয়েছে।`);
    return;
  }
  await handleAddedNumbersComplete(db, tg, chatId, uid, u, walletConfig, platforms, pa.service, grouped, added, ctx);
}

// ============ 7. UPDATE ROUTER (COMMANDS, CALLBACKS, MESSAGES) ============
async function handleTelegramUpdate(update, env, ctx = null) {
  const db = new BotDB(env.DB), tg = new TelegramAPI(env.BOT_TOKEN);
  if (update.callback_query && ctx?.waitUntil) {
    ctx.waitUntil(tg.answerCallbackQuery(update.callback_query.id).catch(() => {}));
  }
  const cbData = update.callback_query?.data || "";
  const msgText = update.message?.text || "";
  const needSummary = cbData === "get_number" || cbData.startsWith("svc|") || cbData.startsWith("country_list|") || cbData.startsWith("cty|") || cbData.startsWith("refresh|") || cbData === "bulk_menu" || cbData.startsWith("bulk_svc|") || cbData === "adm_remove" || cbData.startsWith("adm_rem_") || cbData === "refresh_traffic" || msgText.includes("𝐆𝐞𝐭 𝐍𝐮𝐦𝐛𝐞𝐫") || msgText.toUpperCase().includes("GET NUMBER") || msgText.includes("𝐋𝐢𝐯𝐞 𝐓𝐫𝐚𝐟𝐟𝐢𝐜") || msgText.toUpperCase().includes("LIVE TRAFFIC");
  const actorUid = update.callback_query?.from?.id || update.message?.from?.id || null;
  if (!globalThis._extraIdxReady && ctx?.waitUntil) ctx.waitUntil(db.ensureExtraIndexes());
  await db.preloadCore(actorUid, needSummary);
  let walletConfig = await db.getWalletConfig(), platforms = await db.getPlatforms();
  if (ctx?.waitUntil && walletConfig?.otp_inbox_api?.enabled && (walletConfig.otp_inbox_api.apis || []).some((a) => a?.enabled && a?.url) && cbData !== "user_check_otp" && cbData !== "adm_otp_api_poll") {
    if (!globalThis._otpWatchState?.running && Date.now() - Number(globalThis._lastAnyPollMs || 0) >= 8000) {
      ctx.waitUntil(backgroundPiggybackOtpPoll(db, tg, walletConfig, platforms, ctx));
    }
  }

  // Ban check for non-admin users
  if (actorUid && !isAdminUser(actorUid, env, walletConfig)) {
    const actorU = await db.getUser(actorUid);
    if (actorU?.banned) {
      if (update.callback_query) {
        await tg.answerCallbackQuery(update.callback_query.id, "🚫 Your account is banned.").catch(() => {});
      } else if (update.message?.chat?.type === "private") {
        await tg.sendMessage(update.message.chat.id, "🚫 <b>Your account has been banned by Admin.</b>");
      }
      return new Response("OK");
    }
  }

  if (update.callback_query) {
    const call = update.callback_query, data = call.data || "", uid = String(call.from.id), chatId = call.message?.chat?.id || uid, msgId = call.message?.message_id;
    if (!ctx?.waitUntil) await tg.answerCallbackQuery(call.id).catch(() => {});
    if (data === "noop") return new Response("OK");
    if (data === "check_join") {
      const un = await getUnjoinedChannels(uid, db, tg, env, walletConfig, true);
      if (un.length) { await ensureMembership(uid, chatId, msgId, db, tg, env, walletConfig); return new Response("OK"); }
      await tg.deleteMessage(chatId, msgId).catch(() => {});
      const jUser = await db.getUser(uid);
      await tg.sendMessage(chatId, "✅ <b>Verified!</b> Welcome to the bot.", { reply_markup: mainMenuKb(isAdminUser(uid, env, walletConfig), canShowClaimBonus(jUser, walletConfig), globalThis._appOrigin, uid) });
      return new Response("OK");
    }
    if (!(await ensureMembership(uid, chatId, msgId, db, tg, env, walletConfig, ctx))) return new Response("OK");
    if (data === "get_number") {
      const sum = await db.getAllNumbersSummary();
      await tg.safeEditMessage(chatId, msgId, `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.get_number, "📱")} Select a Service</b></blockquote>`, servicesKbAvailable(sum, walletConfig, platforms));
    } else if (data.startsWith("svc|") || data.startsWith("country_list|")) {
      const svc = data.split("|")[1], cmap = await db.getCountryCounts(svc);
      await tg.safeEditMessage(chatId, msgId, `<blockquote><b>${getPlatformEmojiHtml(svc, platforms)} ${escapeHtml(svc)} — Select Country</b></blockquote>`, countriesKb(svc, cmap, walletConfig));
    } else if (data.startsWith("cty|") || data.startsWith("refresh|")) {
      const [, svc, cc] = data.split("|");
      let stripOverride = null;
      if (data.startsWith("refresh|")) {
        const origRows = call.message?.reply_markup?.inline_keyboard || [];
        for (const row of origRows) {
          for (const b of row) {
            const cbd = String(b?.callback_data || "");
            if (cbd.startsWith("cc_tog|on|")) stripOverride = true;
            else if (cbd.startsWith("cc_tog|off|")) stripOverride = false;
          }
        }
      }
      await deliverNumbersToUser(db, tg, chatId, msgId, uid, svc, cc, walletConfig, platforms, ctx, stripOverride);
    } else if (data.startsWith("cc_tog|")) {
      const [, mode, dialRaw] = data.split("|");
      const dial = String(dialRaw || "").replace(/[^\d]/g, "");
      const origRows = call.message?.reply_markup?.inline_keyboard || [];
      const newRows = origRows.map((row) => row.map((b) => {
        if (b?.callback_data && b.callback_data.startsWith("cc_tog|")) {
          return mode === "off"
            ? btn("✅ Add Code", { callback_data: `cc_tog|on|${dial}`, icon_custom_emoji_id: CUSTOM_EMOJIS.check, style: "success" })
            : btn("❌ Remove Code", { callback_data: `cc_tog|off|${dial}`, icon_custom_emoji_id: CUSTOM_EMOJIS.cross, style: "danger" });
        }
        const copyVal = String(b?.copy_text?.text || "").trim();
        const isNumBtn = Boolean(copyVal) || (!b?.callback_data && !b?.url && !b?.web_app && /^\+?\d{6,}$/.test(String(b?.text || "").trim()));
        if (isNumBtn) {
          const curNum = copyVal || String(b?.text || "").trim();
          let nextNum = curNum;
          if (mode === "off") {
            nextNum = stripDialPrefix(curNum, dial);
          } else {
            const s = curNum.replace(/^\+/, "");
            if (curNum.startsWith("+")) nextNum = curNum;
            else nextNum = dial ? `+${dial}${s}` : `+${s}`;
          }
          return btn(nextNum, { copy_text: nextNum, icon_custom_emoji_id: CUSTOM_EMOJIS.number_copy, style: "success" });
        }
        const cloned = { ...b };
        if (!cloned.style && !globalThis._disableBtnStyle) cloned.style = autoClassifyButtonStyle(cloned.text, cloned.callback_data);
        return cloned;
      }));
      const savePref = async () => {
        const curU = await db.getUser(uid);
        if (curU) {
          curU.hide_country_code = mode === "off";
          await db.saveUser(uid, curU);
        }
      };
      const editP = tg.call("editMessageReplyMarkup", { chat_id: chatId, message_id: msgId, reply_markup: ikb(newRows) });
      if (ctx?.waitUntil) { ctx.waitUntil(savePref()); await editP; }
      else await Promise.all([editP, savePref()]);
      return new Response("OK");
    } else if (data === "bulk_menu") {
      if (walletConfig.bulk_system_enabled === false) {
        await tg.safeEditMessage(chatId, msgId, "🔴 <b>Bulk Number System</b> is currently disabled by Admin.", ikb([[btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const u = await db.getUser(uid);
      const limit = Math.floor(Number(u?.bulk_limit || 0));
      if (!u?.bulk_enabled || limit <= 0) {
        const liveSupUrl = getLiveSupportUrl(walletConfig);
        const kb = ikb([
          [btn("📩 Send Approval Request", { callback_data: "bulk_req_start", style: "success" })],
          ...(liveSupUrl
            ? [[btn("💬 Contact Admin", { url: liveSupUrl, style: "primary" }), btn("💬 Live Chat", { callback_data: "start_live_support", style: "primary" })]]
            : [[btn("💬 Contact Admin (Help Desk)", { callback_data: "start_live_support", style: "primary" })]]),
          [btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, "🔒 <b>Bulk Number Access Required</b>\n\nঅ্যাডমিনের অ্যাপ্রুভাল ছাড়া কেউ বাল্ক নাম্বার নিতে পারবেন না।\n\nনিচের <b>📩 Send Approval Request</b>-এ ক্লিক করে আপনি কতগুলো নাম্বার নিতে চান তা জানান অথবা <b>অ্যাডমিনের সাথে যোগাযোগ করুন</b>।", kb);
        return new Response("OK");
      }
      const sum = await db.getAllNumbersSummary();
      const allowedSet = getBulkAllowedServicesSet(walletConfig);
      const svcButtons = [];
      for (const svc of Object.keys(platforms || {})) {
        if (!allowedSet.has(svc)) continue;
        let totStock = 0;
        for (const [c, cnt] of Object.entries(sum?.[svc] || {})) {
          if (!isServiceCountryHidden(walletConfig, svc, c) && cnt > 0) totStock += cnt;
        }
        if (totStock > 0) {
          const [bText, bOpts] = serviceBtnProps(svc, platforms, { callback_data: `bulk_svc|${svc}` }, ` (${totStock})`);
          svcButtons.push(btn(bText, bOpts));
        }
      }
      const rows = [];
      if (svcButtons.length) {
        for (let i = 0; i < svcButtons.length; i += 2) rows.push(svcButtons.slice(i, i + 2));
      } else {
        rows.push([btn(allowedSet.size ? "🚫 No Numbers Available" : "🔒 No Bulk Services Enabled", { callback_data: "noop", icon_custom_emoji_id: CUSTOM_EMOJIS.trash, style: "danger" })]);
      }
      rows.push([btn("📩 Request Limit Increase", { callback_data: "bulk_req_start", style: "primary" })]);
      rows.push([btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      const cdMins = Math.max(0, Number(u.bulk_cooldown_mins || 0)), cdRem = getBulkCooldownRemaining(u);
      const cdLine = cdMins > 0 ? `\n• <b>Cooldown:</b> ${cdMins} min(s)${cdRem > 0 ? ` (⏳ Wait <b>${formatDurationShort(cdRem)}</b>)` : " (✅ Ready)"}` : "";
      const promptLine = allowedSet.size
        ? (svcButtons.length ? "📱 <b>Select a Service below for Bulk Numbers:</b>" : "⚠️ <i>অনুমোদিত সার্ভিসে এই মুহূর্তে কোনো নাম্বার স্টকে নেই।</i>")
        : "🔒 <i>বর্তমানে কোনো সার্ভিসে বাল্ক নাম্বার নেওয়া চালু করা নেই। অ্যাডমিন সার্ভিস চালু করলে এখানে দেখতে পাবেন।</i>";
      const hdr = `<blockquote><b>🟢 Bulk Number System</b>\n\n• <b>Your Batch Limit:</b> ${limit} numbers\n• <b>Hold Time:</b> ${Math.round(getHoldSeconds(walletConfig) / 60)} minutes${cdLine}\n• <b>Delivery:</b> Instant .txt file</blockquote>\n\n${promptLine}`;
      await tg.safeEditMessage(chatId, msgId, hdr, ikb(rows));
    } else if (data.startsWith("bulk_svc|")) {
      if (walletConfig.bulk_system_enabled === false) {
        await tg.safeEditMessage(chatId, msgId, "🔴 <b>Bulk Number System</b> is currently disabled by Admin.", ikb([[btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const svc = data.slice("bulk_svc|".length);
      const u = await db.getUser(uid);
      const limit = Math.floor(Number(u?.bulk_limit || 0));
      if (!u?.bulk_enabled || limit <= 0) {
        await tg.safeEditMessage(chatId, msgId, "🔒 <b>Bulk Number Access Required</b>\n\nPlease request approval first.", ikb([[btn("📩 Send Approval Request", { callback_data: "bulk_req_start", style: "success" })], [btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      if (!isBulkServiceAllowed(walletConfig, svc)) {
        await tg.safeEditMessage(chatId, msgId, `🚫 <b>${escapeHtml(svc)}</b> সার্ভিসে বর্তমানে বাল্ক নাম্বার নেওয়া বন্ধ রয়েছে।`, ikb([[btn("🔙 Back to Services", { callback_data: "bulk_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const cmap = await db.getCountryCounts(svc);
      const buttons = [];
      for (const c of Object.keys(cmap || {}).sort()) {
        const cnt = cmap[c] || 0;
        if (isServiceCountryHidden(walletConfig, svc, c) || cnt <= 0) continue;
        const flagEid = resolveCountryFlagEid(c, walletConfig);
        buttons.push(btn(`${getCountryButtonLabel(c)} (${cnt})`, { callback_data: `bulk_cty|${svc}|${c}`, ...(flagEid ? { icon_custom_emoji_id: flagEid } : {}), style: "primary" }));
      }
      const rows = [];
      if (buttons.length) {
        for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
      } else {
        rows.push([btn("🚫 No Numbers Left", { callback_data: "noop", icon_custom_emoji_id: CUSTOM_EMOJIS.trash, style: "danger" })]);
      }
      rows.push([btn("🔙 Back to Services", { callback_data: "bulk_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      const hdr = `<blockquote>${getPlatformEmojiHtml(svc, platforms)} <b>Bulk — ${escapeHtml(svc)}</b>\n\n• <b>Your Batch Limit:</b> ${limit} numbers\n• <b>Hold Time:</b> ${Math.round(getHoldSeconds(walletConfig) / 60)} minutes</blockquote>\n\n🌍 <b>Select a Country below:</b>`;
      await tg.safeEditMessage(chatId, msgId, hdr, ikb(rows));
    } else if (data === "bulk_req_start") {
      const u = await db.getUser(uid);
      if (u) { u.pending_action = { action: "bulk_req_submit" }; await db.saveUser(uid, u); }
      const defaultPrompt = "📩 <b>Bulk Number Approval Request</b>\n\nএকসাথে <b>কতগুলো নাম্বার</b> লাগবে এবং <b>কেন / কোন সার্ভিসের কাজে</b> লাগবে তা বিস্তারিত লিখে পাঠান (যেমন: <code>30টি নাম্বার লাগবে Facebook কাজের জন্য</code>):\n\n<i>অ্যাডমিন যাচাই করে আপনার লিমিট ও সময় নির্ধারণ করে দেবেন।</i>\n\nবাতিল করতে /cancel লিখুন।";
      await tg.sendMessage(chatId, walletConfig.bulk_request_prompt || defaultPrompt);
    } else if (data.startsWith("bulk_cty|")) {
      if (walletConfig.bulk_system_enabled === false) {
        await tg.safeEditMessage(chatId, msgId, "🔴 <b>Bulk Number System</b> is currently disabled by Admin.", ikb([[btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const [, svc, ccode] = data.split("|");
      const u = await db.getUser(uid);
      const limit = Math.floor(Number(u?.bulk_limit || 0));
      if (!u?.bulk_enabled || limit <= 0) {
        await tg.safeEditMessage(chatId, msgId, "🔒 <b>Bulk Number Access Required</b>\n\nPlease request approval from Help Desk.", ikb([[btn("💬 Request Approval (Help Desk)", { callback_data: "start_live_support", style: "success" })], [btn("🔙 Back", { callback_data: "get_number", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      if (!isBulkServiceAllowed(walletConfig, svc)) {
        await tg.safeEditMessage(chatId, msgId, `🚫 <b>${escapeHtml(svc)}</b> সার্ভিসে বর্তমানে বাল্ক নাম্বার নেওয়া বন্ধ রয়েছে।`, ikb([[btn("🔙 Back to Services", { callback_data: "bulk_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const cmap = await db.getCountryCounts(svc);
      let stock = await db.countCountryStock(svc, ccode, 501);
      if (stock <= 0 || isServiceCountryHidden(walletConfig, svc, ccode)) {
        if (stock <= 0 && cmap[ccode]) {
          await db._updateNumSummary((sum) => { if (sum?.[svc]) delete sum[svc][ccode]; });
        }
        await tg.safeEditMessage(chatId, msgId, `❌ No numbers left for <b>${escapeHtml(svc)}</b> (${escapeHtml(getCountryDisplayName(ccode))}).`, ikb([[btn("🔙 Back to Countries", { callback_data: `bulk_svc|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      if (stock < 501 && stock !== Number(cmap[ccode] || 0)) {
        await db._updateNumSummary((sum) => { if (!sum[svc]) sum[svc] = {}; sum[svc][ccode] = stock; });
      } else if (stock >= 501 && Number(cmap[ccode] || 0) > stock) {
        stock = Number(cmap[ccode]);
      }
      const maxAllowed = Math.min(limit, stock);
      const presets = [5, 10, 15, 20, 30, 50, 100, 150, 200].filter((n) => n <= maxAllowed);
      if (maxAllowed > 0 && !presets.includes(maxAllowed)) presets.push(maxAllowed);
      const shownPresets = presets.slice(0, 6);
      const rows = [];
      for (let i = 0; i < shownPresets.length; i += 2) {
        rows.push(shownPresets.slice(i, i + 2).map((q) => btn(`📦 ${q} Numbers`, { callback_data: `bulk_get|${svc}|${ccode}|${q}`, style: "success" })));
      }
      rows.push([btn(`📱 ✏️ Custom (1-${maxAllowed})`, { callback_data: `bulk_custom|${svc}|${ccode}`, style: "primary" })]);
      rows.push([btn("💬 Increase Limit (Live Chat)", { callback_data: "start_live_support", style: "primary" })]);
      rows.push([btn("🔙 Back to Countries", { callback_data: `bulk_svc|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      const [dial] = splitCountryProvider(ccode);
      const bCdMins = Math.max(0, Number(u.bulk_cooldown_mins || 0)), bCdRem = getBulkCooldownRemaining(u);
      const bCdLine = bCdMins > 0 ? `\n• <b>Cooldown:</b> ${bCdMins} min(s)${bCdRem > 0 ? ` (⏳ Wait <b>${formatDurationShort(bCdRem)}</b>)` : " (✅ Ready)"}` : "";
      const hdr = `<blockquote><b>${getCountryFlagEmoji(dial)} ${escapeHtml(getCountryDisplayName(ccode))}</b> (${escapeHtml(svc)})\n\n• <b>Available Stock:</b> ${stock}\n• <b>Your Limit:</b> ${limit} numbers${bCdLine}\n• <b>Hold Time:</b> ${Math.round(getHoldSeconds(walletConfig) / 60)} minutes</blockquote>\n\nHow many numbers do you want?`;
      await tg.safeEditMessage(chatId, msgId, hdr, ikb(rows));
    } else if (data.startsWith("bulk_get|")) {
      const [, svc, ccode, qtyStr] = data.split("|");
      await deliverBulkNumbersToUser(db, tg, chatId, uid, svc, ccode, parseInt(qtyStr, 10), walletConfig, platforms, ctx);
    } else if (data.startsWith("bulk_custom|")) {
      const [, svc, ccode] = data.split("|");
      const u = await db.getFreshUser(uid);
      const limit = Math.floor(Number(u?.bulk_limit || 0));
      if (!u?.bulk_enabled || limit <= 0) {
        await tg.sendMessage(chatId, "🔒 Bulk Number access is not approved on your account. Contact Admin first.");
        return new Response("OK");
      }
      const cdRem = getBulkCooldownRemaining(u);
      if (cdRem > 0) {
        const cdMins = Math.max(0, Number(u?.bulk_cooldown_mins || 0));
        await tg.sendMessage(chatId, `⏳ <b>Cooldown Active!</b>\n\nআপনি প্রতি <b>${cdMins} মিনিট</b> পরপর সর্বোচ্চ <b>${limit}টি</b> বাল্ক নাম্বার নিতে পারবেন।\nআবার নিতে পারবেন: <b>${formatDurationShort(cdRem)}</b> পর।`);
        return new Response("OK");
      }
      u.pending_action = { action: "bulk_custom_qty", service: svc, country: ccode };
      await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `📱 ✏️ Enter how many numbers you want (<b>1 - ${limit}</b>):\n\nSend /cancel to abort.`);
    } else if (data === "refresh_traffic") {
      const tStats = await getTrafficStats(db, walletConfig);
      const r = await tg.safeEditMessage(chatId, msgId, tStats, trafficViewKb(globalThis._appOrigin, false, uid));
      if (!r?.ok && !(r?.description || "").toLowerCase().includes("not modified")) {
        await tg.safeEditMessage(chatId, msgId, tStats, trafficViewKb(globalThis._appOrigin, true, uid));
      }
    } else if (data === "user_check_otp") {
      const cnt = await pollOtpInboxApis(db, tg, walletConfig, platforms, true, null, ctx);
      if (cnt === 0) triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx, 20000, 2500);
      await tg.sendMessage(chatId, cnt > 0 ? `✅ Delivered <b>${cnt}</b> new OTP(s) to inbox!` : "⏳ Watching panel for your OTP... It will arrive in your inbox automatically as soon as it lands!");
    } else if (data === "refresh_wallet" || data === "wallet_back") {
      const u = await db.getUser(uid);
      if (u?.pending_action?.action === "withdraw_amount" || u?.pending_action?.action === "set_wallet") {
        u.pending_action = null;
        await db.saveUser(uid, u);
      }
      await tg.safeEditMessage(chatId, msgId, await formatWalletMessage(db, uid, walletConfig), walletViewKb(walletConfig, u));
    } else if (data === "refresh_profile" || data === "profile_back") {
      const u = await db.getUser(uid);
      await tg.safeEditMessage(chatId, msgId, await formatProfileStatusMessage(db, uid, walletConfig, platforms), profileViewKb(walletConfig, u));
    } else if (data.startsWith("toggle_currency|")) {
      const src = data.split("|")[1] || "wallet";
      if (!isDualCurrencyEnabled(walletConfig)) {
        await tg.safeEditMessage(chatId, msgId, "⚠️ <b>Dollar (USD $) / Dual Currency</b> বর্তমানে অ্যাডমিন দ্বারা বন্ধ (OFF) করা আছে।\n\nডিফল্ট কারেন্সি: <b>🇧🇩 BDT (৳)</b>", ikb([[btn("🔙 Back", { callback_data: src === "profile" ? "profile_back" : "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        return new Response("OK");
      }
      const u = (await db.getUser(uid)) || {};
      const curNow = getUserCurrency(u, walletConfig);
      const nextCur = curNow === "USD" ? "BDT" : "USD";
      const curBadge = curNow === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)";
      const nextBadge = nextCur === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)";
      const usdRate = getUsdRate(walletConfig);
      const bal = Number(u.balance || 0);
      await tg.safeEditMessage(
        chatId,
        msgId,
        `💱 <b>Change Currency Confirmation</b>\n\n`
        + `• <b>Current:</b> ${curBadge}\n`
        + `• <b>Switch To:</b> <b>${nextBadge}</b>\n`
        + `• <b>Exchange Rate:</b> <code>$1 USD = ৳${usdRate.toFixed(2)} BDT</code>\n`
        + `• <b>Balance Preview:</b> <b>${fmtCurrency(bal, curNow, walletConfig, { code: true })}</b> → <b>${fmtCurrency(bal, nextCur, walletConfig, { code: true })}</b>\n\n`
        + `কারেন্সি পরিবর্তন নিশ্চিত করতে নিচের <b>Confirm</b> বাটনে চাপুন:`,
        ikb([
          [btn(`✅ Confirm Switch to ${nextCur}`, { callback_data: `confirm_currency|${src}|${nextCur}`, style: "success" })],
          [btn("❌ Cancel", { callback_data: src === "profile" ? "profile_back" : "wallet_back", style: "danger" })],
        ])
      );
    } else if (data.startsWith("confirm_currency|")) {
      const [, src = "wallet", rawCur = "BDT"] = data.split("|");
      const nextCur = isDualCurrencyEnabled(walletConfig) && String(rawCur).toUpperCase() === "USD" ? "USD" : "BDT";
      const u = (await db.getUser(uid)) || {};
      u.currency = nextCur;
      await db.saveUser(uid, u);
      if (src === "profile") {
        await tg.safeEditMessage(chatId, msgId, await formatProfileStatusMessage(db, uid, walletConfig, platforms), profileViewKb(walletConfig, u));
      } else {
        await tg.safeEditMessage(chatId, msgId, await formatWalletMessage(db, uid, walletConfig), walletViewKb(walletConfig, u));
      }
    } else if (data === "set_wallet_menu") {
      const u = await db.getUser(uid);
      const btns = Object.entries(walletConfig.withdraw_methods || {}).map(([m, d]) => {
        const hasW = Boolean(String(u?.wallets?.[m] || "").trim());
        return btn(`${wdMethodIcon(m)} ${m}${hasW ? " ✅" : ""}`, { callback_data: `set_w|${m}`, icon_custom_emoji_id: d.emoji_id || CUSTOM_EMOJIS.set_wallet, style: hasW ? "success" : "primary" });
      });
      const rows = [];
      for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
      rows.push([btn("🔙 Back", { callback_data: "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      await tg.safeEditMessage(chatId, msgId, "⚙️ <b>Select a wallet method to set/edit:</b>", ikb(rows));
    } else if (data.startsWith("set_w|")) {
      const [, m, flowFlag] = data.split("|");
      const u = await db.getUser(uid);
      if (u) { u.pending_action = { action: "set_wallet", method: m, next_withdraw: flowFlag === "wd" }; await db.saveUser(uid, u); }
      await tg.sendMessage(chatId, `✏️ আপনার <b>${escapeHtml(m)}</b> পেমেন্ট নাম্বার/ওয়ালেট লিখে পাঠান (বা /cancel):`);
    } else if (data === "withdraw_menu") {
      if (walletConfig.withdraw_enabled === false) { await tg.sendMessage(chatId, "🔴 <b>Withdraw System is currently OFF!</b>\n\nঅ্যাডমিন উইথড্র সাময়িকভাবে বন্ধ রেখেছেন, চালু হলেই উইথড্র করতে পারবেন।"); return new Response("OK"); }
      const u = await db.getUser(uid), cur = getUserCurrency(u, walletConfig);
      if (u?.pending_action?.action === "withdraw_amount" || u?.pending_action?.action === "set_wallet") {
        u.pending_action = null;
        await db.saveUser(uid, u);
      }
      const mBtns = Object.entries(walletConfig.withdraw_methods || {}).map(([m, d]) => {
        const hasW = Boolean(String(u?.wallets?.[m] || "").trim());
        const minInCur = getMinWithdrawableInCurrency(d.min_withdraw ?? 10, cur, getUsdRate(walletConfig));
        const minLbl = cur === "USD" ? `$${minInCur.toFixed(2)}` : `৳${minInCur}`;
        return btn(`${wdMethodIcon(m)} ${m} (${minLbl}) ${hasW ? "✅" : "⚠️"}`, { callback_data: `wd_method|${m}`, style: hasW ? "success" : "primary" });
      });
      const rows = [];
      for (let i = 0; i < mBtns.length; i += 2) rows.push(mBtns.slice(i, i + 2));
      rows.push([btn("📜 Withdraw History", { callback_data: "my_wd_history|0|wallet", style: "primary" }), btn("🔙 Back", { callback_data: "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      await tg.safeEditMessage(chatId, msgId, `💸 <b>Select Withdrawal Method</b> (${cur === "USD" ? "🇺🇸 USD $" : "🇧🇩 BDT ৳"})\n💰 <b>Balance:</b> ${fmtDualCurrency(u?.balance || 0, cur, walletConfig)}\n\n<i>যেকোনো মেথডে ট্যাপ করুন (নাম্বার সেট না থাকলে সাথে সাথে সেট করে নেওয়া যাবে):</i>`, ikb(rows));
    } else if (data.startsWith("wd_method|")) {
      if (walletConfig.withdraw_enabled === false) { await tg.sendMessage(chatId, "🔴 <b>Withdraw System is currently OFF!</b>\n\nঅ্যাডমিন উইথড্র সাময়িকভাবে বন্ধ রেখেছেন।"); return new Response("OK"); }
      const m = data.split("|")[1], u = await db.getFreshUser(uid);
      if (!u?.wallets?.[m]) {
        u.pending_action = { action: "set_wallet", method: m, next_withdraw: true };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `📱 আপনার <b>${escapeHtml(m)}</b> নাম্বারটি এখনো সেট করা নেই।\n\nএখনই আপনার <b>${escapeHtml(m)}</b> নাম্বার লিখে পাঠান — সেভ হওয়ার সাথে সাথেই উইথড্র অ্যামাউন্ট অপশন খুলে যাবে! (অথবা /cancel)`);
        return new Response("OK");
      }
      const cur = getUserCurrency(u, walletConfig);
      u.pending_action = { action: "withdraw_amount", method: m, currency: cur }; await db.saveUser(uid, u);
      await sendWithdrawAmountPrompt(tg, chatId, msgId, u, m, walletConfig, true);
    } else if (data.startsWith("wd_custom|")) {
      if (walletConfig.withdraw_enabled === false) { await tg.sendMessage(chatId, "🔴 <b>Withdraw System is currently OFF!</b>\n\nঅ্যাডমিন উইথড্র সাময়িকভাবে বন্ধ রেখেছেন।"); return new Response("OK"); }
      const m = data.split("|")[1], u = await db.getFreshUser(uid);
      if (!u) return new Response("OK");
      const cur = getUserCurrency(u, walletConfig), rate = getUsdRate(walletConfig);
      const minW = Number(walletConfig.withdraw_methods?.[m]?.min_withdraw ?? 10);
      const minInCur = getMinWithdrawableInCurrency(minW, cur, rate);
      const maxInCur = getMaxWithdrawableInCurrency(Number(u.balance || 0), cur, rate);
      if (maxInCur < minInCur || maxInCur <= 0) {
        const minStr = cur === "USD" ? `$${minInCur.toFixed(2)}` : `৳${minInCur}`;
        await tg.sendMessage(chatId, `⚠️ আপনার উইথড্রযোগ্য ব্যালেন্স সর্বনিম্ন <b>${minStr}</b>-এর কম।`);
        return new Response("OK");
      }
      u.pending_action = { action: "withdraw_amount", method: m, currency: cur };
      await db.saveUser(uid, u);
      const minLbl = cur === "USD" ? `$${minInCur.toFixed(2)}` : `৳${minInCur}`;
      const maxLbl = cur === "USD" ? `$${maxInCur.toFixed(2)}` : `৳${maxInCur}`;
      const exAmt = cur === "USD" ? maxInCur.toFixed(2) : String(Math.min(maxInCur, minInCur + 2));
      await tg.sendMessage(chatId, `✏️ <b>Custom Amount (${escapeHtml(m)})</b>\n\nআপনি কত উইথড্র করতে চান লিখে পাঠান${cur === "BDT" ? " (পয়েন্ট/দশমিক ছাড়া পূর্ণসংখ্যায়)" : ""}:\n• <b>সর্বনিম্ন:</b> <code>${minLbl}</code>\n• <b>সর্বোচ্চ (Withdrawable):</b> <code>${maxLbl}</code>\n\nউদাহরণ: <code>${exAmt}</code> লিখুন (বাতিল করতে /cancel দিন)`);
    } else if (data.startsWith("wd_quick|")) {
      const [, m, valStr] = data.split("|");
      await withKeyLock(`user:${uid}`, async () => {
        const u = await db.getFreshUser(uid);
        if (!u) return;
        const cur = getUserCurrency(u, walletConfig), rate = getUsdRate(walletConfig);
        const rawAmt = valStr === "all" ? getMaxWithdrawableInCurrency(Number(u.balance || 0), cur, rate) : parseFloat(valStr);
        await submitWithdrawalRequest(db, tg, env, chatId, uid, u, m, rawAmt, cur, walletConfig, msgId);
      });
    } else if (data.startsWith("my_wd_history|")) {
      const [, pStr, src] = data.split("|");
      const view = await buildUserWithdrawHistoryView(db, walletConfig, uid, parseInt(pStr, 10) || 0, src || "wallet");
      await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
    } else if (data.startsWith("my_wd_detail|")) {
      const [, wId, src, pStr] = data.split("|");
      const [w, u] = await Promise.all([db.getWithdrawal(wId), db.getUser(uid)]);
      if (!w || String(w.user_id) !== String(uid)) { await tg.sendMessage(chatId, "❌ Withdraw record not found."); return new Response("OK"); }
      const cur = getUserCurrency(u, walletConfig);
      const acc = resolveWdAccount(w, u) || "N/A";
      const txt = `💳 <b>Withdraw Details</b> <code>${escapeHtml(w.id)}</code>\n\n📌 <b>Status:</b> ${formatWdStatusBadge(w.status)}\n🏦 <b>Method:</b> ${escapeHtml(w.method)}\n📱 <b>Wallet Number:</b> <code>${escapeHtml(acc)}</code>\n💰 <b>Amount:</b> ${fmtDualCurrency(w.amount, cur, walletConfig)}\n⏰ <b>Time:</b> ${formatWdTimeBd(w.ts)}`;
      const kbRows = [];
      if (acc && acc !== "N/A") kbRows.push([btn(`📋 Copy Number: ${acc.slice(0, 24)}`, { copy_text: acc, style: "primary" })]);
      kbRows.push([btn("💸 Withdraw Again", { callback_data: "withdraw_menu", style: "success" }), btn("🔙 Back to History", { callback_data: `my_wd_history|${pStr || 0}|${src || "wallet"}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
      await tg.safeEditMessage(chatId, msgId, txt, ikb(kbRows));
    } else if (data === "referral_menu" || data.startsWith("referral_menu|")) {
      const fromProfile = data.endsWith("|profile");
      if (!globalThis._botUsername) {
        const me = await tg.getMe();
        if (me.ok && me.result?.username) globalThis._botUsername = me.result.username;
      }
      const uname = globalThis._botUsername || "bot", u = (await db.getUser(uid)) || {};
      const cur = getUserCurrency(u, walletConfig);
      const pct = Number(walletConfig.referral_percent ?? 5);
      const link = `https://t.me/${uname}?start=ref_${uid}`;
      const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(`Join this bot to get virtual numbers & instant OTPs!`)}`;
      const refText = `<blockquote>👥 <b>Refer &amp; Earn ${pct}% Commission</b></blockquote>\n\n🔗 <b>Your Referral Link:</b>\n<code>${link}</code>\n\n🎁 <b>Commission:</b> <b>${pct}%</b> lifetime on every OTP your referrals receive!\n👤 <b>Total Referrals:</b> <b>${u.referral_count || 0}</b>\n💰 <b>Total Ref Earned:</b> ${fmtDualCurrency(u.referral_earnings || 0, cur, walletConfig)}`;
      await tg.safeEditMessage(chatId, msgId, refText, ikb([
        [btn("📋 Copy Link", { copy_text: link, style: "success" }), btn("📤 Share Link", { url: shareUrl, style: "primary" })],
        [btn("🔙 Back", { callback_data: fromProfile ? "profile_back" : "wallet_back", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
      ]));
    } else if (data === "refresh_leaderboard") {
      const [txt] = await formatLeaderboardMessage(db, uid, tg);
      const res = await tg.safeEditMessage(chatId, msgId, txt, leaderboardViewKb(globalThis._appOrigin, false, uid));
      if (!res?.ok && !(res?.description || "").toLowerCase().includes("not modified")) {
        await tg.safeEditMessage(chatId, msgId, txt, leaderboardViewKb(globalThis._appOrigin, true, uid));
      }
    } else if (data.startsWith("claim_lb|")) {
      const cid = data.split("|")[1];
      await withKeyLock(`user:${uid}`, async () => {
        const lb = await db.getFreshLeaderboard(), cl = lb.claims?.[cid];
        if (cl && String(cl.user_id) === uid && cl.status === "pending" && nowTs() <= (cl.expires_at || 0)) {
          cl.status = "claimed"; await db.saveLeaderboard(lb);
          const u = await db.getFreshUser(uid); if (u) { u.balance = Number(((u.balance || 0) + Number(cl.amount || 0)).toFixed(4)); await db.saveUser(uid, u); }
          const cur = getUserCurrency(u, walletConfig);
          await tg.sendMessage(chatId, `🎉 Claimed ${fmtDualCurrency(cl.amount, cur, walletConfig)}!`);
        } else await tg.sendMessage(chatId, "⚠️ Claim unavailable or expired.");
      });
    } else if (data === "refresh_claim_bonus") {
      const u = await db.getUser(uid);
      await tg.safeEditMessage(chatId, msgId, await formatClaimBonusMessage(db, uid, walletConfig), claimBonusKb(u, walletConfig));
    } else if (data === "claim_bonus_confirm") {
      const cfg = getClaimBonusConfig(walletConfig);
      if (!cfg.enabled) {
        await tg.sendMessage(chatId, "🔴 Claim Bonus is currently disabled.");
        return new Response("OK");
      }
      await withKeyLock(`bonus:${uid}`, async () => {
        const [u, totalOtpsRaw] = await Promise.all([db.getFreshUser(uid), db.getUserTotalOtps(uid)]);
        if (!u) return;
        const totalTiers = cfg.tiers.length;
        const tierIdx = getUserBonusTier(u);
        if (tierIdx >= totalTiers) {
          await tg.safeEditMessage(chatId, msgId, "🏆 <b>বর্তমান সব বোনাস টার্গেট সম্পন্ন!</b>\n\nআপনার সব বোনাস ক্লেইম হয়ে গেছে। নতুন টার্গেট যুক্ত হলে আবার এখানেই দেখতে পাবেন!");
          return;
        }
        const cur = cfg.tiers[tierIdx], uCur = getUserCurrency(u, walletConfig);
        const totalOtps = Math.max(0, Number(totalOtpsRaw || 0));
        if (totalOtps < cur.required_otps) {
          await tg.sendMessage(chatId, `⏳ You need <b>${cur.required_otps - totalOtps}</b> more OTP(s) to claim Target #${tierIdx + 1} (${fmtDualCurrency(cur.reward_bdt, uCur, walletConfig)})!`);
          return;
        }
        u.bonus_tier = tierIdx + 1;
        u.bonus_claimed_otps = cur.required_otps;
        u.balance = Number(((u.balance || 0) + cur.reward_bdt).toFixed(4));
        u.bonus_total_earned = Number(((u.bonus_total_earned || 0) + cur.reward_bdt).toFixed(2));
        await db.saveUser(uid, u);
        if (u.bonus_tier >= totalTiers) {
          await tg.safeEditMessage(chatId, msgId, `🎉 <b>Bonus Claimed (Target #${tierIdx + 1})!</b>\n\n💰 <b>Added:</b> +${fmtDualCurrency(cur.reward_bdt, uCur, walletConfig)}\n💵 <b>New Balance:</b> ${fmtDualCurrency(u.balance, uCur, walletConfig)}\n\n🏆 <i>বর্তমান টার্গেট সম্পন্ন হয়েছে! নতুন টার্গেট যোগ হলেই আবার ক্লেইম করতে পারবেন।</i>`);
        } else {
          await tg.safeEditMessage(chatId, msgId, `🎉 <b>Bonus Claimed (Target #${tierIdx + 1})!</b>\n\n💰 <b>Added:</b> +${fmtDualCurrency(cur.reward_bdt, uCur, walletConfig)}\n💵 <b>New Balance:</b> ${fmtDualCurrency(u.balance, uCur, walletConfig)}`, ikb([[btn(`🎯 Next Target (#${u.bonus_tier + 1})`, { callback_data: "refresh_claim_bonus", style: "success" })]]));
        }
      });
    } else if (data === "start_live_support") {
      const u = await db.getUser(uid); if (u) { u.pending_action = { action: "live_support" }; await db.saveUser(uid, u); }
      await tg.sendMessage(chatId, "💬 Send your message for Admin Support (or /cancel):");
    } else if (data === "open_method_hub") {
      if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx))) return new Response("OK");
      await openMethodHubForUser(db, tg, chatId, uid, env, walletConfig, platforms);
    } else if (data.startsWith("view_svc_method|")) {
      const svc = data.slice("view_svc_method|".length);
      const customList = await db.getFreshMethodLibrary(walletConfig);
      const svcItem = findMethodItemForService(customList, svc);
      if (svcItem) {
        await sendMethodItemToChat(tg, chatId, svcItem, true);
        return new Response("OK");
      }
      const entry = getMethodVideoEntry(walletConfig, svc);
      if (!entry) {
        await tg.sendMessage(chatId, `⚠️ <b>${escapeHtml(svc)}</b> Method বর্তমানে যুক্ত করা নেই।`);
        return new Response("OK");
      }
      await sendSingleMethodPost(tg, chatId, entry, `${svc} Method`);
      await tg.sendMessage(chatId, "📌 অন্য সার্ভিসের মেথড দেখতে চাইলে নিচের বাটনে চাপুন:", {
        reply_markup: ikb([[btn("🔙 Back to Method Services", { callback_data: "open_method_hub", icon_custom_emoji_id: CUSTOM_EMOJIS.back, style: "primary" })]]),
      });
    } else if (data.startsWith("view_method|")) {
      const mId = data.slice("view_method|".length);
      const customList = await db.getFreshMethodLibrary(walletConfig);
      const item = customList.find((x) => String(x?.id || "") === mId);
      if (!item) {
        await tg.sendMessage(chatId, "⚠️ এই মেথডটি আর পাওয়া যাচ্ছে না।");
        return new Response("OK");
      }
      await sendMethodItemToChat(tg, chatId, item, true);
    } else if (isAdminUser(uid, env, walletConfig)) {
      if (data === "adm_panel") await tg.safeEditMessage(chatId, msgId, "👑 <b>Admin Control Hub</b>", adminPanelKb(uid, env, walletConfig));
      else if (data === "adm_manage_admins_menu" && isSuperAdmin(uid, env)) {
        const subs = walletConfig.sub_admins || {};
        const rows = Object.entries(subs).map(([id, info]) => [btn(`🗑️ Remove Admin ${info?.name || id}`, { callback_data: `adm_del_subadmin|${id}`, style: "danger" })]);
        rows.push([btn("➕ Add Sub-Admin", { callback_data: "adm_add_subadmin", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `👑 <b>Manage Sub-Admins (${Object.keys(subs).length})</b>\n\nAdd or remove sub-admins:`, ikb(rows));
      } else if (data === "adm_add_subadmin" && isSuperAdmin(uid, env)) {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_add_subadmin" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "👑 Enter the <b>Telegram User ID</b> to make Sub-Admin:\n\nSend /cancel to abort.");
      } else if (data.startsWith("adm_del_subadmin|") && isSuperAdmin(uid, env)) {
        const sid = data.slice("adm_del_subadmin|".length);
        if (walletConfig.sub_admins) delete walletConfig.sub_admins[sid];
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `🗑️ Removed Sub-Admin <code>${escapeHtml(sid)}</code>.`, ikb([[btn("👑 Back to Manage Admins", { callback_data: "adm_manage_admins_menu" })]]));
      }
      else if (data === "adm_menu_platforms") {
        const ceOn = walletConfig?.use_custom_emojis !== false;
        const allowedCnt = getBulkAllowedServicesSet(walletConfig).size;
        const totSvcCnt = Object.keys(platforms || {}).length;
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🌐 <b>Platforms, Services &amp; Icons</b>\n\n• <b>Bulk Enabled Services:</b> ${allowedCnt}/${totSvcCnt}\n• <b>Custom Emoji Mode:</b> ${ceOn ? "ON ✅ (অটো ফলব্যাক চালু)" : "OFF ❌ (শুধু সাধারণ ইমোজি)"}`,
          ikb([
            [btn("🌐 Services (Add/Remove)", { callback_data: "adm_platforms_menu", style: "success" }), btn(`🟢 Bulk Services (${allowedCnt}/${totSvcCnt})`, { callback_data: "adm_bulk_services_menu", style: "primary" })],
            [btn("🎨 Custom Emoji Icons", { callback_data: "adm_plat_icons_quick", style: "primary" }), btn("📦 Manage Providers", { callback_data: "adm_providers_menu" })],
            [btn(`✨ Custom Emojis: ${ceOn ? "ON ✅" : "OFF ❌"}`, { callback_data: "adm_toggle_custom_emojis", style: ceOn ? "success" : "danger" }), btn("🎬 Method (Video/File/Text)", { callback_data: "adm_method_videos_menu", style: "primary" })],
            [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data === "adm_toggle_custom_emojis") {
        walletConfig.use_custom_emojis = walletConfig?.use_custom_emojis === false;
        await db.saveWalletConfig(walletConfig);
        const ceOn = walletConfig.use_custom_emojis !== false;
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ <b>Custom Emoji Mode</b> is now <b>${ceOn ? "ON ✅" : "OFF ❌ (Normal Icons Active)"}</b>!\n\n${ceOn ? "টেলিগ্রাম কাস্টম ইমোজি সাপোর্ট না করলে বট নিজেই সাধারণ আইকনে ফিরে যাবে।" : "এখন পুরো বটে শুধু সাধারণ ইউনিকোড আইকন দেখাবে।"}`,
          ikb([[btn("🌐 Back to Services Menu", { callback_data: "adm_menu_platforms", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      }
      else if (data === "adm_plat_icons_quick") {
        const svcKeys = Object.keys(platforms);
        const rows = [];
        for (let i = 0; i < svcKeys.length; i += 2) {
          rows.push(svcKeys.slice(i, i + 2).map((p) => {
            const [bText, bOpts] = serviceBtnProps(p, platforms, { callback_data: `adm_plat_icon|${p}`, style: getPlatformEmojiId(p, platforms) ? "success" : "primary" });
            return btn(bText, bOpts);
          }));
        }
        rows.push([btn("🌐 Manage Services", { callback_data: "adm_platforms_menu" }), btn("🔙 Back", { callback_data: "adm_menu_platforms", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "🎨 <b>Set Service Custom Emoji ID</b>\n\nযে সার্ভিসের <code>custom_emoji_id</code> বা আইকন সেট/পরিবর্তন করতে চান, নিচ থেকে সেই সার্ভিসে ট্যাপ করুন:", ikb(rows));
      }
      else if (data === "adm_method_videos_menu") {
        const enabled = walletConfig?.method_videos_enabled !== false;
        const mv = walletConfig?.method_videos || {};
        const [customList, curU] = await Promise.all([db.getMethodLibrary(walletConfig), db.getUser(uid)]);
        if (curU?.pending_action?.action === "adm_cmv_media" || curU?.pending_action?.action === "adm_cmv_title") {
          curU.pending_action = null;
          await db.saveUser(uid, curU);
        }
        const svcs = [...new Set([...Object.keys(platforms || {}), ...Object.keys(mv).filter((k) => k !== "__default__")])];
        const rows = [];
        for (let i = 0; i < svcs.length; i += 2) {
          rows.push(svcs.slice(i, i + 2).map((s) => {
            const mId = `svc_${s}`;
            const item = customList.find((x) => String(x?.id || "") === mId);
            const cnt = item ? getMethodPosts(item).length : 0;
            const hasAny = cnt > 0 || Boolean(mv[s]);
            const selfOff = !isServiceSelfNumMethodEnabled(walletConfig, s);
            const suffix = cnt > 0 ? ` (${cnt})${selfOff ? " 🔕" : ""}` : (mv[s] ? ` 🔗${selfOff ? " 🔕" : ""}` : "");
            const [bTxt, bOpts] = serviceBtnProps(s, platforms, { callback_data: `adm_cmv_svc|${s}`, style: hasAny ? "success" : "primary" }, suffix);
            return btn(bTxt, bOpts);
          }));
        }
        const legacyItems = customList.filter((x) => x?.id && !String(x.id).startsWith("svc_") && getMethodPosts(x).length > 0);
        for (const item of legacyItems) {
          const cnt = getMethodPosts(item).length;
          rows.push([
            btn(`${methodItemIcon(item)} ${item.title}${cnt > 1 ? ` (${cnt})` : ""}`, { callback_data: item.id === "m_main_feed" ? "adm_cmv_chat" : `adm_cmv_view|${item.id}`, style: "primary" }),
            btn("🗑️", { callback_data: `adm_cmv_del|${item.id}`, style: "danger" }),
          ]);
        }
        rows.push([btn("➕ New Custom Method Folder", { callback_data: "adm_cmv_add", style: "primary" }), btn(enabled ? "🟢 Number Button: ON" : "🔴 Number Button: OFF", { callback_data: "adm_mv_toggle", style: enabled ? "success" : "danger" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🎬 <b>Method Management — Select Service</b>\n\n`
          + `প্রথমে নিচ থেকে <b>সার্ভিস সিলেক্ট করুন</b> (যেমন Facebook, Telegram, Tiktok):\n`
          + `• এরপর ওই সার্ভিসের ভেতরে সরাসরি <b>ভিডিও 🎥, টেক্সট 📝, ইমেজ 🖼️, ভয়েস 🎤 ও ফাইল 📁</b> পোস্ট, প্রিভিউ এবং ডিলিট করতে পারবেন।\n`
          + `• ইউজাররাও <b>🎬 Method</b>-এ গিয়ে সার্ভিস বেছে সেই সার্ভিসের মেথড দেখতে পাবে।`,
          ikb(rows)
        );
      } else if (data.startsWith("adm_cmv_svc|")) {
        const svc = data.slice("adm_cmv_svc|".length);
        await renderAdminServiceMethodMenu(db, tg, chatId, msgId, uid, svc, walletConfig, platforms);
      } else if (data.startsWith("adm_cmv_num_tog|")) {
        const svc = data.slice("adm_cmv_num_tog|".length);
        if (!walletConfig.method_num_btn_disabled || typeof walletConfig.method_num_btn_disabled !== "object") {
          walletConfig.method_num_btn_disabled = {};
        }
        const norm = normalizeServiceName(svc);
        const lowSvc = String(svc).toLowerCase();
        const lowNorm = String(norm).toLowerCase();
        const currentlyOn = isServiceSelfNumMethodEnabled(walletConfig, svc);
        for (const k of Object.keys(walletConfig.method_num_btn_disabled)) {
          if (k.toLowerCase() === lowSvc || k.toLowerCase() === lowNorm) delete walletConfig.method_num_btn_disabled[k];
        }
        if (currentlyOn) walletConfig.method_num_btn_disabled[svc] = true;
        await db.saveWalletConfig(walletConfig);
        await renderAdminServiceMethodMenu(db, tg, chatId, msgId, uid, svc, walletConfig, platforms);
      } else if (data === "adm_cmv_chat") {
        const [list, u] = await Promise.all([db.getFreshMethodLibrary(walletConfig), db.getUser(uid)]);
        if (u) { u.pending_action = { action: "adm_cmv_media", methodId: "m_main_feed", title: "🎬 Method Feed" }; await db.saveUser(uid, u); }
        const mainFeed = list.find((x) => String(x?.id || "") === "m_main_feed");
        const feedPosts = mainFeed ? getMethodPosts(mainFeed) : [];
        const chatRows = [];
        if (feedPosts.length) {
          chatRows.push(...buildMethodPostManageRows(mainFeed, 25));
          chatRows.push([btn("▶️ Preview All", { callback_data: "view_method|m_main_feed", style: "primary" }), btn(`📢 Notify Users (${feedPosts.length})`, { callback_data: "adm_cmv_notify|m_main_feed", style: "success" })]);
          chatRows.push([btn("✅ Save & Finish", { callback_data: "adm_cmv_done|m_main_feed", style: "success" }), btn("🗑️ Clear All", { callback_data: "adm_cmv_del|m_main_feed", style: "danger" })]);
        } else {
          chatRows.push([btn("✅ Done", { callback_data: "adm_cmv_done|m_main_feed", style: "primary" })]);
        }
        chatRows.push([btn("🔙 Back to Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const chatTxt = `💬 <b>Direct Chat Post (${feedPosts.length}টি পোস্ট)</b>\n\n`
          + `এখন সরাসরি এখানেই সাধারণ চ্যাটের মতো যা খুশি পাঠান:\n`
          + `🎥 <b>ভিডিও</b> • 🎤 <b>ভয়েস</b> • 🎵 <b>অডিও</b> • 📁 <b>ফাইল</b> • 🖼️ <b>ছবি</b> • 📝 <b>টেক্সট</b>\n\n`
          + (feedPosts.length ? `👇 <b>আপনার পোস্টগুলো:</b> (প্রিভিউ দেখতে নামে চাপুন, মুছতে পাশে <b>🗑️ Delete</b> চাপুন)` : `<i>এখনো কোনো পোস্ট দেওয়া হয়নি — এখনই নিচে মেসেজ/ভিডিও পাঠান!</i>`);
        await tg.safeEditMessage(chatId, msgId, chatTxt, ikb(chatRows));
      } else if (data === "adm_cmv_add") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_cmv_title" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "🎬 <b>Add New Method</b>\n\nপ্রথমে মেথডটির <b>নাম/টাইটেল</b> লিখুন (যেমন: <code>Facebook Method #1</code> বা <code>Clone APK + Video</code>):\n\nSend /cancel to abort.");
      } else if (data === "adm_cmv_done" || data.startsWith("adm_cmv_done|")) {
        const mId = data.includes("|") ? data.slice("adm_cmv_done|".length) : "";
        const [list, u] = await Promise.all([mId ? db.getMethodLibrary(walletConfig) : Promise.resolve([]), db.getUser(uid)]);
        if (u) { u.pending_action = null; await db.saveUser(uid, u); }
        const hasPosts = mId && list.some((x) => String(x?.id || "") === mId && getMethodPosts(x).length > 0);
        const doneRows = [];
        if (hasPosts) doneRows.push([btn("📢 Notify Users", { callback_data: `adm_cmv_notify|${mId}`, style: "success" })]);
        if (mId.startsWith("svc_")) {
          const svc = mId.slice(4);
          doneRows.push([btn(`📂 ${svc} Method`, { callback_data: `adm_cmv_svc|${svc}`, style: "primary" }), btn("🔙 Services", { callback_data: "adm_method_videos_menu" })]);
        } else {
          doneRows.push([btn("🎬 Method Services", { callback_data: "adm_method_videos_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]);
        }
        await tg.safeEditMessage(
          chatId,
          msgId,
          hasPosts
            ? "✅ <b>Method Saved!</b>\nইউজাররা এখন <b>🎬 Method</b>-এ গিয়ে এই সার্ভিস সিলেক্ট করলেই ভিডিও, ভয়েস, ছবি, টেক্সট ও ফাইল দেখতে পারবে।\n\nচাইলে নিচের <b>📢 Notify Users</b> চাপলে সাথে সাথেই সব ইউজারের ইনবক্সে নোটিফিকেশন চলে যাবে:"
            : "ℹ️ কোনো পোস্ট যোগ করা হয়নি, তাই মেথড সেভ করা হয়নি।",
          ikb(doneRows)
        );
      } else if (data.startsWith("adm_cmv_notify|")) {
        const mId = data.slice("adm_cmv_notify|".length);
        const [list, curU] = await Promise.all([db.getMethodLibrary(walletConfig), db.getUser(uid)]);
        if (curU?.pending_action?.action === "adm_cmv_media") {
          curU.pending_action = null;
          await db.saveUser(uid, curU);
        }
        const item = list.find((x) => String(x?.id || "") === mId);
        if (!item) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Method not found.", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const posts = getMethodPosts(item);
        const notifTxt = `🔥 <b>New Method Added!</b>\n\n`
          + `${methodItemIcon(item)} <b>Method:</b> <b>${escapeHtml(item.title)}</b>\n\n`
          + `🎥 ভিডিও, ভয়েস, ছবি, ফাইল ও টেক্সট গাইড এখন বটেই লাইভ আছে। নিচে ক্লিক করে এখনই দেখে নিন!`;
        const openBtn = (posts.length === 1 && posts[0].url && /^https?:\/\//i.test(String(posts[0].url)))
          ? btn(`▶️ ${item.title}`, { url: String(posts[0].url), style: "success" })
          : btn(`👀 ${item.title} দেখুন`, { callback_data: `view_method|${item.id}`, style: "success" });
        const notifKb = ikb([[openBtn], [btn("🎬 All Methods", { callback_data: "open_method_hub", style: "primary" })]]);
        const runP = deliverToAllUsers(db, tg, (id) => tg.sendMessage(id, notifTxt, { reply_markup: notifKb }), chatId, `🎬 New Method (${escapeHtml(item.title)})`);
        if (ctx?.waitUntil) ctx.waitUntil(runP); else await runP;
        const viewCb = item.id.startsWith("svc_") ? `adm_cmv_svc|${item.id.slice(4)}` : (item.id === "m_main_feed" ? "adm_cmv_chat" : `adm_cmv_view|${item.id}`);
        await tg.safeEditMessage(chatId, msgId, `🚀 <b>Notification Sending!</b>\n\n<b>${escapeHtml(item.title)}</b>-এর নোটিফিকেশন সব ইউজারের ইনবক্সে পাঠানো হচ্ছে। পাঠানো শেষ হলে রিপোর্ট চলে আসবে।`, ikb([[btn("📂 View Method", { callback_data: viewCb, style: "primary" }), btn("🎬 Method Services", { callback_data: "adm_method_videos_menu" })]]));
      } else if (data.startsWith("adm_cmv_addmore|")) {
        const mId = data.slice("adm_cmv_addmore|".length);
        const customList = await db.getMethodLibrary(walletConfig);
        const item = customList.find((x) => String(x?.id || "") === mId);
        if (!item) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Method not found.", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_cmv_media", methodId: item.id, title: item.title }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `📂 <b>${escapeHtml(item.title)}</b>-এ নতুন পোস্ট যোগ করুন:\n\nএখন পরপর <b>ভিডিও 🎥, ফাইল 📁, ছবি 🖼️, টেক্সট 📝 বা লিংক 🔗</b> পাঠান। শেষ হলে নিচের Done চাপুন:`, { reply_markup: ikb([[btn("✅ Save & Finish", { callback_data: `adm_cmv_done|${item.id}`, style: "success" })]]) });
      } else if (data.startsWith("adm_cmv_view|")) {
        const mId = data.slice("adm_cmv_view|".length);
        const customList = await db.getMethodLibrary(walletConfig);
        const item = customList.find((x) => String(x?.id || "") === mId);
        if (!item) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Method item not found.", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const posts = getMethodPosts(item);
        const postLines = posts.map((p, idx) => {
          const ico = methodItemIcon(p);
          const desc = p.url
            ? escapeHtml(p.url)
            : (p.type === "text"
              ? escapeHtml(String(p.text || "").slice(0, 60)) + (String(p.text || "").length > 60 ? "..." : "")
              : (p.file_name ? escapeHtml(p.file_name) : escapeHtml(String(p.type || "video").toUpperCase())));
          return `${idx + 1}. ${ico} ${desc}`;
        });
        const kbRows = [
          [btn("➕ Add Video / Voice / File / Text", { callback_data: `adm_cmv_addmore|${item.id}`, style: "success" }), btn("📢 Notify Users", { callback_data: `adm_cmv_notify|${item.id}`, style: "success" })],
          ...buildMethodPostManageRows(item, 25),
          [btn("▶️ Preview All", { callback_data: `view_method|${item.id}`, style: "primary" }), btn("🗑️ Delete Whole Method", { callback_data: `adm_cmv_del|${item.id}`, style: "danger" })],
          [btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ];
        await tg.safeEditMessage(chatId, msgId, `${methodItemIcon(item)} <b>${escapeHtml(item.title)}</b> (${posts.length}টি পোস্ট)\n\nযেকোনো পোস্টে ক্লিক করে প্রিভিউ দেখতে বা <b>🗑️ Delete</b> দিয়ে ওই নির্দিষ্ট পোস্টটি মুছতে পারেন:\n\n${postLines.join("\n") || "<i>Empty</i>"}`, ikb(kbRows));
      } else if (data.startsWith("adm_cmv_pview|")) {
        const [, mId, idxStr] = data.split("|");
        const idx = parseInt(idxStr, 10);
        const list = await db.getFreshMethodLibrary(walletConfig);
        const item = list.find((x) => String(x?.id || "") === mId);
        const post = item ? getMethodPosts(item)[idx] : null;
        if (!post) {
          await tg.sendMessage(chatId, "⚠️ এই পোস্টটি আর পাওয়া যাচ্ছে না।");
          return new Response("OK");
        }
        await sendSingleMethodPost(tg, chatId, post, `${item.title} (#${idx + 1})`);
      } else if (data.startsWith("adm_cmv_pmove|") || data.startsWith("adm_cmv_rev|")) {
        const isRev = data.startsWith("adm_cmv_rev|");
        const parts = data.split("|");
        const mId = parts[1];
        const idx = isRev ? -1 : parseInt(parts[2], 10);
        const dir = isRev ? "" : parts[3];
        await db.updateMethodLibraryAtomic(walletConfig, (list) => {
          const item = list.find((x) => String(x?.id || "") === mId);
          if (!item) return false;
          const posts = getMethodPosts(item);
          if (posts.length < 2) return false;
          if (isRev) {
            posts.reverse();
          } else {
            const swapWith = dir === "up" ? idx - 1 : idx + 1;
            if (idx < 0 || idx >= posts.length || swapWith < 0 || swapWith >= posts.length) return false;
            const tmp = posts[idx];
            posts[idx] = posts[swapWith];
            posts[swapWith] = tmp;
          }
          item.posts = posts;
          item.manual_order = true;
          return true;
        });
        if (mId.startsWith("svc_")) {
          await renderAdminServiceMethodMenu(db, tg, chatId, msgId, uid, mId.slice(4), walletConfig, platforms);
        } else if (mId === "m_main_feed") {
          const list = await db.getFreshMethodLibrary(walletConfig);
          const mainFeed = list.find((x) => String(x?.id || "") === "m_main_feed");
          const feedPosts = mainFeed ? getMethodPosts(mainFeed) : [];
          const chatRows = [];
          if (feedPosts.length) {
            chatRows.push(...buildMethodPostManageRows(mainFeed, 25));
            chatRows.push([btn("▶️ Preview All", { callback_data: "view_method|m_main_feed", style: "primary" }), btn(`📢 Notify Users (${feedPosts.length})`, { callback_data: "adm_cmv_notify|m_main_feed", style: "success" })]);
            chatRows.push([btn("✅ Save & Finish", { callback_data: "adm_cmv_done|m_main_feed", style: "success" }), btn("🗑️ Clear All", { callback_data: "adm_cmv_del|m_main_feed", style: "danger" })]);
          } else {
            chatRows.push([btn("✅ Done", { callback_data: "adm_cmv_done|m_main_feed", style: "primary" })]);
          }
          chatRows.push([btn("🔙 Back to Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
          await tg.safeEditMessage(chatId, msgId, `💬 <b>Direct Chat Post (${feedPosts.length}টি পোস্ট)</b>\n\n✅ ক্রম আপডেট হয়েছে (১ম পোস্ট উপরে ও পরেরগুলো নিচে)।`, ikb(chatRows));
        } else {
          const list = await db.getFreshMethodLibrary(walletConfig);
          const item = list.find((x) => String(x?.id || "") === mId);
          if (!item) {
            await tg.safeEditMessage(chatId, msgId, "⚠️ Method item not found.", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
            return new Response("OK");
          }
          const posts = getMethodPosts(item);
          const kbRows = [
            [btn("➕ Add Video / Voice / File / Text", { callback_data: `adm_cmv_addmore|${item.id}`, style: "success" }), btn("📢 Notify Users", { callback_data: `adm_cmv_notify|${item.id}`, style: "success" })],
            ...buildMethodPostManageRows(item, 25),
            [btn("▶️ Preview All", { callback_data: `view_method|${item.id}`, style: "primary" }), btn("🗑️ Delete Whole Method", { callback_data: `adm_cmv_del|${item.id}`, style: "danger" })],
            [btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ];
          await tg.safeEditMessage(chatId, msgId, `${methodItemIcon(item)} <b>${escapeHtml(item.title)}</b> (${posts.length}টি পোস্ট)\n\n✅ ক্রম আপডেট হয়েছে (উপর থেকে নিচে ক্রমানুসারে):`, ikb(kbRows));
        }
      } else if (data.startsWith("adm_cmv_pdel|")) {
        const [, mId, idxStr] = data.split("|");
        const idx = parseInt(idxStr, 10);
        const list = await db.getFreshMethodLibrary(walletConfig);
        const item = list.find((x) => String(x?.id || "") === mId);
        const post = item ? getMethodPosts(item)[idx] : null;
        if (!post) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ পোস্টটি পাওয়া যায়নি।", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const pdelBackCb = mId.startsWith("svc_") ? `adm_cmv_svc|${mId.slice(4)}` : (mId === "m_main_feed" ? "adm_cmv_chat" : `adm_cmv_view|${mId}`);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `⚠️ <b>Delete Method Post?</b>\n\n📂 <b>Method:</b> ${escapeHtml(item.title)}\n📌 <b>Post:</b> ${escapeHtml(formatMethodPostLabel(post, idx))}\n\nআপনি কি নিশ্চিতভাবে এই পোস্টটি ডিলিট করতে চান?`,
          ikb([
            [btn("✅ হ্যাঁ, ডিলিট করুন", { callback_data: `adm_cmv_pdel_ok|${mId}|${idx}`, style: "danger" }), btn("❌ বাতিল", { callback_data: pdelBackCb, style: "primary" })],
          ])
        );
      } else if (data.startsWith("adm_cmv_pdel_ok|")) {
        const [, mId, idxStr] = data.split("|");
        const idx = parseInt(idxStr, 10);
        let remaining = 0;
        await withKeyLock("method_library", async () => {
          const list = await db.getFreshMethodLibrary(walletConfig);
          const itemIdx = list.findIndex((x) => String(x?.id || "") === mId);
          if (itemIdx >= 0) {
            const posts = getMethodPosts(list[itemIdx]);
            if (idx >= 0 && idx < posts.length) posts.splice(idx, 1);
            if (!posts.length) list.splice(itemIdx, 1);
            else list[itemIdx].posts = posts;
            remaining = posts.length;
            await db.saveMethodLibrary(list);
          }
        });
        const backBtns = mId.startsWith("svc_")
          ? [btn(`📂 Back to ${mId.slice(4)} Method`, { callback_data: `adm_cmv_svc|${mId.slice(4)}`, style: "primary" }), btn("🔙 Services", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]
          : (mId === "m_main_feed"
            ? [btn("💬 Back to Direct Chat Post", { callback_data: "adm_cmv_chat", style: "primary" }), btn("🔙 Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]
            : (remaining > 0
              ? [btn("📂 View Folder", { callback_data: `adm_cmv_view|${mId}`, style: "primary" }), btn("🔙 Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]
              : [btn("🔙 Back to Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]));
        await tg.safeEditMessage(chatId, msgId, `🗑️ পোস্ট #${idx + 1} সফলভাবে ডিলিট করা হয়েছে!`, ikb([backBtns]));
      } else if (data.startsWith("adm_cmv_pop|")) {
        const mId = data.slice("adm_cmv_pop|".length);
        await withKeyLock("method_library", async () => {
          const list = await db.getFreshMethodLibrary(walletConfig);
          const item = list.find((x) => String(x?.id || "") === mId);
          if (item) {
            const posts = getMethodPosts(item);
            if (posts.length > 1) {
              posts.pop();
              item.posts = posts;
              await db.saveMethodLibrary(list);
            }
          }
        });
        await tg.safeEditMessage(chatId, msgId, "↩️ শেষের পোস্টটি মুছে ফেলা হয়েছে।", ikb([[btn("📂 View Method", { callback_data: `adm_cmv_view|${mId}`, style: "primary" }), btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data.startsWith("adm_cmv_del|")) {
        const mId = data.slice("adm_cmv_del|".length);
        const list = await db.getFreshMethodLibrary(walletConfig);
        const item = list.find((x) => String(x?.id || "") === mId);
        if (!item) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Method not found.", ikb([[btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `⚠️ <b>Delete Entire Method?</b>\n\n📂 <b>${escapeHtml(item.title)}</b> (${getMethodPosts(item).length}টি পোস্ট)\n\nএটি ডিলিট করলে এর ভেতরের সব পোস্ট মুছে যাবে। নিশ্চিত করুন:`,
          ikb([[btn("✅ হ্যাঁ, ডিলিট করুন", { callback_data: `adm_cmv_del_ok|${mId}`, style: "danger" }), btn("❌ বাতিল", { callback_data: "adm_method_videos_menu", style: "primary" })]])
        );
      } else if (data.startsWith("adm_cmv_del_ok|")) {
        const mId = data.slice("adm_cmv_del_ok|".length);
        await withKeyLock("method_library", async () => {
          const prev = await db.getFreshMethodLibrary(walletConfig);
          await db.saveMethodLibrary(prev.filter((x) => String(x?.id || "") !== mId));
        });
        if (Array.isArray(walletConfig?.custom_method_videos)) {
          walletConfig.custom_method_videos = walletConfig.custom_method_videos.filter((x) => String(x?.id || "") !== mId);
          await db.saveWalletConfig(walletConfig);
        }
        await tg.safeEditMessage(chatId, msgId, "🗑️ Method deleted successfully.", ikb([[btn("🔙 Back to Method Menu", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_mv_toggle") {
        walletConfig.method_videos_enabled = walletConfig?.method_videos_enabled === false;
        await db.saveWalletConfig(walletConfig);
        const onNow = walletConfig.method_videos_enabled !== false;
        await tg.safeEditMessage(chatId, msgId, `✅ নাম্বারের নিচের <b>Method</b> বাটন এখন <b>${onNow ? "🟢 ON (দেখাবে)" : "🔴 OFF (বন্ধ)"}</b> রয়েছে।`, ikb([[btn("🔙 Back to Method Services", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data.startsWith("adm_mv_svc|")) {
        const svc = data.slice("adm_mv_svc|".length);
        const cur = walletConfig?.method_videos?.[svc] || null;
        const curDesc = typeof cur === "string"
          ? `🔗 <code>${escapeHtml(cur)}</code>`
          : (cur && typeof cur === "object"
            ? `${methodItemIcon(cur)} <b>Direct ${escapeHtml(String(cur.type || "video").toUpperCase())}</b> Saved (Telegram Server)`
            : "<i>Not Set (Hidden from users)</i>");
        const kb = ikb([
          [btn("🎥 Upload Video / Link", { callback_data: `adm_mv_set|${svc}`, style: "success" })],
          ...(cur && typeof cur === "object" ? [[btn("▶️ Preview Video", { callback_data: `view_svc_method|${svc}`, style: "primary" })]] : []),
          ...(cur ? [[btn("🗑️ Remove Video", { callback_data: `adm_mv_del|${svc}`, style: "danger" })]] : []),
          [btn("🔙 Back", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `📹 <b>${escapeHtml(svc)} Number-Page Method</b>\n\n• <b>Status:</b> ${curDesc}\n• <i>এটি ইউজাররা <b>${escapeHtml(svc)}</b>-এর নাম্বার নেওয়ার সময় নিচে বাটন হিসেবে দেখতে পাবে।</i>`, kb);
      } else if (data.startsWith("adm_mv_set|")) {
        const svc = data.slice("adm_mv_set|".length);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_method_video", service: svc }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `📹 <b>${escapeHtml(svc)}</b> নাম্বারের জন্য মেথড দিন:\n\nসরাসরি একটি <b>🎥 ভিডিও</b> (বা ভয়েস/ফাইল/টেক্সট) এখানে আপলোড/ফরওয়ার্ড করুন <b>অথবা</b> <code>https://</code> লিংক পাঠান:\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_mv_del|")) {
        const svc = data.slice("adm_mv_del|".length);
        if (walletConfig.method_videos) delete walletConfig.method_videos[svc];
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `🗑️ Removed Method video link for <b>${escapeHtml(svc)}</b>.`, ikb([[btn("🔙 Back to Method Videos", { callback_data: "adm_method_videos_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      }
      else if (data === "adm_platforms_menu") {
        const svcKeys = Object.keys(platforms);
        const allowedSet = getBulkAllowedServicesSet(walletConfig);
        const rows = [];
        for (let i = 0; i < svcKeys.length; i += 2) {
          rows.push(svcKeys.slice(i, i + 2).map((p) => {
            const bulkMark = allowedSet.has(p) ? " [Bulk]" : "";
            const [bText, bOpts] = serviceBtnProps(p, platforms, { callback_data: `adm_plat_manage|${p}`, style: allowedSet.has(p) ? "success" : "primary" }, bulkMark);
            return btn(bText, bOpts);
          }));
        }
        rows.push([btn("➕ Add New Service", { callback_data: "adm_add_platform", style: "success" }), btn(`🟢 Bulk Setup (${allowedSet.size}/${svcKeys.length})`, { callback_data: "adm_bulk_services_menu", style: "primary" })]);
        rows.push([btn("📱 Numbers Menu", { callback_data: "adm_menu_numbers" }), btn("🔙 Back", { callback_data: "adm_menu_platforms", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `🌐 <b>Services &amp; Bulk Settings (${svcKeys.length})</b>\n\n• সবুজ <code>[Bulk]</code> থাকা সার্ভিসগুলোতে বাল্ক নাম্বার নেওয়া যাবে\n• যেকোনো সার্ভিসে ট্যাপ করে <b>Bulk Number ON/OFF</b>, আইকন বা ডিলিট করতে পারবেন:`, ikb(rows));
      } else if (data.startsWith("adm_plat_manage|")) {
        const svc = data.slice("adm_plat_manage|".length);
        const view = adminPlatformManageView(svc, walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_plat_bulk_tog|")) {
        const svc = data.slice("adm_plat_bulk_tog|".length);
        const allowed = getBulkAllowedServicesSet(walletConfig);
        if (allowed.has(svc)) allowed.delete(svc);
        else allowed.add(svc);
        walletConfig.bulk_allowed_services = [...allowed];
        await db.saveWalletConfig(walletConfig);
        const view = adminPlatformManageView(svc, walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_plat_nicon|")) {
        const svc = data.slice("adm_plat_nicon|".length);
        const pObj = getPlatformObj(svc, platforms) || {};
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_set_normal_icon", service: svc }; await db.saveUser(uid, u);
        await tg.sendMessage(
          chatId,
          `😀 <b>Set Normal Icon for ${escapeHtml(svc)}</b>\n• <b>Current Normal Icon:</b> ${pObj.icon ? escapeHtml(pObj.icon) : "<i>Not Set</i>"}\n\nযেকোনো একটি সাধারণ ইমোজি পাঠান (যেমন: <code>📘</code>, <code>💬</code>, <code>🔍</code>, <code>🎮</code>, <code>🛒</code>, <code>📱</code>):\n<i>(এটি কাস্টম ইমোজির ফলব্যাক হিসেবেও কাজ করবে)</i>\n\nবাতিল করতে /cancel লিখুন।`
        );
      } else if (data.startsWith("adm_plat_eid_clear|")) {
        const svc = data.slice("adm_plat_eid_clear|".length);
        if (!platforms[svc]) platforms[svc] = { name: svc, short: svc.slice(0, 3).toUpperCase() };
        delete platforms[svc].emoji_id;
        platforms[svc].icon_cleared = true;
        await db.savePlatforms(platforms);
        globalThis._trafficApiCache = null;
        await tg.safeEditMessage(chatId, msgId, `✅ Removed Custom Emoji ID for <b>${escapeHtml(svc)}</b>.\n${platforms[svc].icon ? `😀 Active Normal Icon: ${escapeHtml(platforms[svc].icon)}` : "ℹ️ আপনি চাইলে এখন একটি সাধারণ আইকন সেট করতে পারেন।"}`, ikb([[btn("😀 Set Normal Icon", { callback_data: `adm_plat_nicon|${svc}`, style: "success" }), btn("🌐 All Services", { callback_data: "adm_platforms_menu", style: "primary" })]]));
      } else if (data.startsWith("adm_plat_icon|")) {
        const svc = data.slice("adm_plat_icon|".length);
        const pObj = getPlatformObj(svc, platforms) || {};
        const curEid = getPlatformEmojiId(svc, platforms);
        const hasAnyIcon = Boolean(curEid || pObj.emoji_id || pObj.icon || pObj.icon_url);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_set_platform_icon", service: svc }; await db.saveUser(uid, u);
        await tg.sendMessage(
          chatId,
          `🎨 <b>Set Icon for ${escapeHtml(svc)}</b>\n• <b>Current ID:</b> ${curEid ? `<code>${escapeHtml(curEid)}</code>` : "<i>Not Set</i>"}${pObj.icon_url ? `\n• <b>Mini App Image URL:</b> <code>${escapeHtml(pObj.icon_url)}</code>` : ""}\n\nনিচের যেকোনো একটি পাঠান:\n১. <b>Custom Emoji ID</b> সরাসরি লিখুন (যেমন: <code>5330470948854314862</code>)\n২. <b>ইমোজি প্যাক লিংক</b> (যেমন: <code>https://t.me/addemoji/AppLogosEmoji</code>)\n৩. <b>টেলিগ্রাম Custom/Premium Emoji</b> সরাসরি সেন্ড করুন\n৪. <b>সাধারণ ইমোজি</b> (<code>🎮</code>, <code>💬</code>, <code>🔍</code>) অথবা মিনি অ্যাপের জন্য <b>PNG URL</b> (<code>https://...png</code>)\n\nবাতিল করতে /cancel লিখুন।`,
          hasAnyIcon ? { reply_markup: ikb([[btn("🗑️ Remove Custom Emoji ID", { callback_data: `adm_plat_icon_clear|${svc}`, style: "danger" })]]) } : {}
        );
      } else if (data.startsWith("adm_pe|")) {
        const idx = parseInt(data.split("|")[1], 10);
        const u = await db.getUser(uid);
        const ctxPick = u?.pick_eid_ctx;
        const item = ctxPick?.items?.[idx];
        const svc = ctxPick?.svc;
        if (!svc || !item?.eid || !platforms[svc]) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Selection expired. Open Manage Services again.", ikb([[btn("🌐 Manage Services", { callback_data: "adm_platforms_menu" })]]));
          return new Response("OK");
        }
        delete platforms[svc].icon_cleared;
        platforms[svc].emoji_id = String(item.eid);
        platforms[svc].icon = item.fb || "🌐";
        delete platforms[svc].icon_url;
        await db.savePlatforms(platforms);
        globalThis._trafficApiCache = null;
        u.pending_action = null; u.pick_eid_ctx = null;
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, `✅ Updated <b>${escapeHtml(svc)}</b> icon: ${getPlatformEmojiHtml(svc, platforms)}\n🆔 <b>custom_emoji_id:</b> <code>${escapeHtml(item.eid)}</code>`, ikb([[btn("🎨 Custom Emoji Icons", { callback_data: "adm_plat_icons_quick", style: "primary" }), btn("📋 All Services", { callback_data: "adm_platforms_menu", style: "success" })]]));
      } else if (data.startsWith("adm_plat_icon_clear|")) {
        const svc = data.slice("adm_plat_icon_clear|".length);
        if (!platforms[svc]) platforms[svc] = { name: svc, short: svc.slice(0, 3).toUpperCase() };
        delete platforms[svc].emoji_id;
        delete platforms[svc].icon;
        delete platforms[svc].icon_url;
        platforms[svc].icon_cleared = true;
        await db.savePlatforms(platforms);
        globalThis._trafficApiCache = null;
        const u = await db.getUser(uid);
        if (u?.pending_action?.action === "adm_set_platform_icon") { u.pending_action = null; await db.saveUser(uid, u); }
        await tg.safeEditMessage(chatId, msgId, `✅ Removed custom emoji/icon for <b>${escapeHtml(svc)}</b>.`, ikb([[btn("🎨 Set New Icon", { callback_data: `adm_plat_icon|${svc}`, style: "success" }), btn("🌐 All Services", { callback_data: "adm_platforms_menu", style: "primary" })]]));
      } else if (data === "adm_add_platform") {
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_add_platform" }; await db.saveUser(uid, u);
        await tg.sendMessage(chatId, "🌐 Send the new <b>Service Name</b> (e.g. <code>Discord</code>, <code>🎮 Discord</code>, or <code>Discord | 5330470948854314862</code>):\nSend /cancel to abort.");
      } else if (data.startsWith("adm_del_plat_confirm|")) {
        const svc = data.split("|")[1];
        const kb = ikb([
          [btn(`✅ Yes, Delete ${svc}`, { callback_data: `adm_del_plat|${svc}`, style: "danger" })],
          [btn("🔙 Cancel", { callback_data: "adm_platforms_menu", style: "primary" })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `⚠️ <b>Confirm Delete Service</b>\n\nAre you sure you want to delete <b>${escapeHtml(svc)}</b>?\n<i>All available numbers under this service will also be removed!</i>`, kb);
      } else if (data.startsWith("adm_del_plat|")) {
        const svc = data.split("|")[1];
        delete platforms[svc];
        globalThis._trafficApiCache = null;
        await Promise.all([db.savePlatforms(platforms), db.removeNumbersByService(svc)]);
        await tg.safeEditMessage(chatId, msgId, `✅ Removed service <b>${escapeHtml(svc)}</b> and its numbers.`, ikb([[btn("🌐 Manage Services", { callback_data: "adm_platforms_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_providers_menu") {
        const provs = await db.getProviders();
        const rows = provs.map((p) => [btn(`❌ ${p}`, { callback_data: `adm_del_prov|${p}`, style: "danger" })]);
        rows.push([btn("➕ Add Provider", { callback_data: "adm_add_provider", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_platforms", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "📦 <b>Manage Providers</b>", ikb(rows));
      } else if (data === "adm_add_provider") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_add_provider" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "📦 Enter new <b>Provider Name</b> (or /cancel):");
      } else if (data.startsWith("adm_del_prov|")) {
        const p = data.split("|")[1], provs = (await db.getProviders()).filter((x) => x !== p);
        await db.saveProviders(provs);
        await tg.safeEditMessage(chatId, msgId, `✅ Deleted provider <b>${escapeHtml(p)}</b>.`, adminPanelKb(uid, env, walletConfig));
      } else if (data === "adm_menu_users") {
        const kb = ikb([
          [btn("🔍 Search User (ID / @username)", { callback_data: "adm_search_user", style: "primary" })],
          [btn("🟢 Bulk Approved Users", { callback_data: "adm_bulk_users_menu", style: "success" })],
          [btn("👥 All Users", { callback_data: "adm_all_users|0", style: "primary" }), btn("📋 Recent Users", { callback_data: "adm_recent_users", style: "primary" })],
          [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, "👥 <b>User Management</b>\n\nSearch or browse users to manage balance, bulk access, or ban/unban:", kb);
      } else if (data === "adm_bulk_settings_menu") {
        const [reqs, approvedRes] = await Promise.all([
          db.getBulkRequests(),
          db.d1.prepare("SELECT COUNT(*) as cnt FROM users WHERE extra LIKE '%\"bulk_enabled\":true%'").first(),
        ]);
        const pendingCnt = reqs.filter((r) => r.status === "pending").length;
        const approvedCnt = Number(approvedRes?.cnt || 0);
        const sysOn = walletConfig.bulk_system_enabled !== false;
        const defLimit = Number(walletConfig.bulk_default_limit || 30);
        const defCd = Math.max(0, Number(walletConfig.bulk_default_cooldown_mins || 0));
        const allKeys = Object.keys(platforms || {});
        const allowedSet = getBulkAllowedServicesSet(walletConfig);
        const allowedNames = allKeys.filter((s) => allowedSet.has(s));
        const kb = ikb([
          [btn(sysOn ? "🟢 Bulk System: ON" : "🔴 Bulk System: OFF", { callback_data: "adm_bulk_sys_toggle", style: sysOn ? "success" : "danger" })],
          [btn(`🌐 Allowed Services (${allowedNames.length}/${allKeys.length})`, { callback_data: "adm_bulk_services_menu", style: "success" })],
          [btn(`📩 Pending Requests (${pendingCnt})`, { callback_data: "adm_bulk_requests", style: pendingCnt > 0 ? "success" : "primary" })],
          [btn(`👥 Bulk Approved Users (${approvedCnt})`, { callback_data: "adm_bulk_users_menu", style: "primary" })],
          [btn(`⚙️ Default: ${defLimit} / ${defCd}m`, { callback_data: "adm_bulk_default_limit", style: "primary" }), btn("🔍 Search User", { callback_data: "adm_search_user", style: "primary" })],
          [btn("✏️ Edit Request Prompt Text", { callback_data: "adm_bulk_req_text", style: "primary" })],
          [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `🟢 <b>Bulk Number Manage</b>\n\n• <b>System Status:</b> ${sysOn ? "🟢 ON" : "🔴 OFF"}\n• <b>Allowed Services:</b> ${allowedNames.length ? allowedNames.map((s) => escapeHtml(s)).join(", ") : "<i>None selected (কোনোটি চালু নেই)</i>"}\n• <b>Pending Requests:</b> ${pendingCnt}\n• <b>Approved Users:</b> ${approvedCnt}\n• <b>Default Quick Limit:</b> ${defLimit} numbers${defCd > 0 ? ` / ${defCd} min(s)` : ""}`, kb);
      } else if (data === "adm_bulk_services_menu") {
        const view = adminBulkServicesView(walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_bulk_svc_tog|")) {
        const keys = Object.keys(platforms || {});
        const idx = parseInt(data.split("|")[1], 10);
        const svc = keys[idx];
        if (!svc) return new Response("OK");
        const allowed = getBulkAllowedServicesSet(walletConfig);
        if (allowed.has(svc)) allowed.delete(svc);
        else allowed.add(svc);
        walletConfig.bulk_allowed_services = [...allowed];
        await db.saveWalletConfig(walletConfig);
        const view = adminBulkServicesView(walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_bulk_svc_all|")) {
        const mode = data.split("|")[1];
        walletConfig.bulk_allowed_services = mode === "on" ? Object.keys(platforms || {}) : [];
        await db.saveWalletConfig(walletConfig);
        const view = adminBulkServicesView(walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_bulk_req_text") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_bulk_req_text" }; await db.saveUser(uid, u); }
        const curTxt = walletConfig.bulk_request_prompt || "📩 Bulk Number Approval Request\n\nআপনি একসাথে কতগুলো নাম্বার নিতে চান এবং কোন সার্ভিস/দেশ লাগবে তা লিখে পাঠান (যেমন: 30 Facebook অথবা 50):\n\nবাতিল করতে /cancel লিখুন।";
        await tg.sendMessage(chatId, `✏️ <b>Edit Bulk Request Prompt Text</b>\n\n<b>Current Text:</b>\n<blockquote>${escapeHtml(curTxt)}</blockquote>\n\nSend the new text you want users to see when they click <b>Send Approval Request</b>.\n\n<i>Send <code>reset</code> to restore default, or /cancel to abort.</i>`);
      } else if (data === "adm_bulk_sys_toggle") {
        walletConfig.bulk_system_enabled = walletConfig.bulk_system_enabled === false;
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `✅ Bulk Number System is now <b>${walletConfig.bulk_system_enabled ? "ON" : "OFF"}</b>.`, ikb([[btn("🟢 Back to Bulk Manage", { callback_data: "adm_bulk_settings_menu" })]]));
      } else if (data === "adm_bulk_default_limit") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_bulk_default_limit" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "⚙️ Enter default Bulk Number limit &amp; cooldown minutes:\n\n• <b>Limit + Minutes:</b> <code>30 10</code> (30 numbers every 10 mins)\n• <b>Limit only:</b> <code>30</code>\n\nSend /cancel to abort.");
      } else if (data === "adm_bulk_requests") {
        const reqs = await db.getBulkRequests();
        const pending = reqs.filter((r) => r.status === "pending");
        if (!pending.length) {
          await tg.safeEditMessage(chatId, msgId, "📩 <b>Pending Bulk Requests</b>\n\n<i>No pending requests right now.</i>", ikb([[btn("🔙 Back", { callback_data: "adm_bulk_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        } else {
          await tg.safeEditMessage(chatId, msgId, `📩 <b>Pending Bulk Requests (${pending.length})</b>\n\nShowing pending requests below:`, ikb([[btn("🗑️ Clear All Requests", { callback_data: "adm_bulk_req_clear", style: "danger" })], [btn("🔙 Back to Bulk Manage", { callback_data: "adm_bulk_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          for (const r of pending.slice(0, 10)) {
            const qBtn = r.req_qty > 0
              ? btn(`⚡ Quick Approve (${r.req_qty})`, { callback_data: `adm_bulk_req_quick|${r.id}|${r.req_qty}`, style: "success" })
              : btn(`⚡ Quick Approve (${walletConfig.bulk_default_limit || 30})`, { callback_data: `adm_bulk_req_quick|${r.id}|${walletConfig.bulk_default_limit || 30}`, style: "success" });
            const kb = ikb([
              [qBtn, btn("✏️ Custom Limit", { callback_data: `adm_bulk_req_approve|${r.id}`, style: "primary" })],
              [btn("💬 Chat User", { callback_data: `adm_bulk_chat|${r.user_id}`, style: "primary" }), btn("👤 View User", { callback_data: `adm_view_user|${r.user_id}` })],
              [btn("❌ Reject", { callback_data: `adm_bulk_req_reject|${r.id}`, style: "danger" }), btn("🗑️ Delete", { callback_data: `adm_bulk_req_del|${r.id}`, style: "danger" })],
            ]);
            await tg.sendMessage(chatId, `📩 <b>Bulk Request</b> <code>${r.id}</code>\n👤 <b>User:</b> ${escapeHtml(r.name || r.user_id)} (<code>${r.user_id}</code>)${r.username ? ` @${escapeHtml(r.username)}` : ""}\n📝 <b>Message:</b> ${escapeHtml(r.note || "N/A")}`, { reply_markup: kb });
          }
        }
      } else if (data.startsWith("adm_bulk_req_del|")) {
        const reqId = data.split("|")[1];
        const reqs = (await db.getBulkRequests()).filter((x) => x.id !== reqId);
        await db.saveBulkRequests(reqs);
        await tg.safeEditMessage(chatId, msgId, `🗑️ Deleted Bulk Request <code>${reqId}</code>.`, ikb([[btn("📩 Pending Requests", { callback_data: "adm_bulk_requests" }), btn("🟢 Bulk Manage", { callback_data: "adm_bulk_settings_menu" })]]));
      } else if (data === "adm_bulk_req_clear") {
        const reqs = (await db.getBulkRequests()).filter((x) => x.status !== "pending");
        await db.saveBulkRequests(reqs);
        await tg.safeEditMessage(chatId, msgId, "🗑️ All pending Bulk Requests cleared.", ikb([[btn("🔙 Back to Bulk Manage", { callback_data: "adm_bulk_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data.startsWith("adm_bulk_chat|")) {
        const tUid = data.split("|")[1];
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bulk_chat_msg", target_uid: tUid }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `💬 Send your message to user <code>${tUid}</code> (or /cancel):`);
      } else if (data.startsWith("adm_bulk_req_quick|")) {
        const [, reqId, qtyStr] = data.split("|");
        const qty = Math.max(1, parseInt(qtyStr, 10) || 30);
        const reqs = await db.getBulkRequests();
        const req = reqs.find((x) => x.id === reqId);
        if (!req || req.status !== "pending") { await tg.safeEditMessage(chatId, msgId, "⚠️ Request already processed."); return new Response("OK"); }
        const tu = await db.getUser(req.user_id);
        const defCd = Math.max(0, Number(walletConfig.bulk_default_cooldown_mins || 0));
        let finalCd = defCd;
        if (tu) {
          tu.bulk_enabled = true;
          tu.bulk_limit = qty;
          if (tu.bulk_cooldown_mins === undefined && defCd > 0) tu.bulk_cooldown_mins = defCd;
          finalCd = Math.max(0, Number(tu.bulk_cooldown_mins || 0));
          await db.saveUser(tu.uid, tu);
        }
        req.status = "approved"; req.approved_limit = qty;
        await db.saveBulkRequests(reqs);
        const cdUserTxt = finalCd > 0 ? `\n⏱️ <b>Cooldown:</b> প্রতি ${finalCd} মিনিট পরপর` : "";
        await tg.sendMessage(req.user_id, `🎉 <b>Bulk Number Request Approved!</b>\n\nঅ্যাডমিন আপনার রিকোয়েস্ট অ্যাপ্রুভ করেছেন।\n📦 <b>Max Batch Limit:</b> ${qty} numbers${cdUserTxt}\n\nএখন <b>Get Number → 🟢 Bulk Number</b> থেকে নাম্বার নিতে পারবেন!`).catch(() => {});
        await tg.safeEditMessage(chatId, msgId, `✅ Approved Bulk Request for <code>${req.user_id}</code>!\n📦 <b>Limit:</b> ${qty} numbers\n⏱️ <b>Cooldown:</b> ${finalCd > 0 ? `${finalCd}m` : "None (0m)"}`, ikb([[btn("⏱️ Change Time/Limit", { callback_data: `adm_user_bulk|${req.user_id}`, style: "primary" }), btn("👤 View User", { callback_data: `adm_view_user|${req.user_id}` })]]));
      } else if (data.startsWith("adm_bulk_req_approve|")) {
        const reqId = data.split("|")[1];
        const reqs = await db.getBulkRequests();
        const req = reqs.find((x) => x.id === reqId);
        if (!req || req.status !== "pending") { await tg.safeEditMessage(chatId, msgId, "⚠️ Request already processed."); return new Response("OK"); }
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_set_bulk_limit", target_uid: req.user_id, req_id: req.id }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ Enter max Bulk Number limit &amp; cooldown minutes for user <code>${req.user_id}</code> (${escapeHtml(req.name || "")}):\n\n• <b>Limit + Minutes:</b> <code>30 10</code> (Max 30 numbers every 10 mins)\n• <b>Limit only:</b> <code>30</code>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_bulk_req_reject|")) {
        const reqId = data.split("|")[1];
        const reqs = await db.getBulkRequests();
        const req = reqs.find((x) => x.id === reqId);
        if (!req || req.status !== "pending") { await tg.safeEditMessage(chatId, msgId, "⚠️ Request already processed."); return new Response("OK"); }
        req.status = "rejected";
        await db.saveBulkRequests(reqs);
        await tg.sendMessage(req.user_id, "❌ আপনার Bulk Number রিকোয়েস্টটি বাতিল করা হয়েছে। বিস্তারিত জানতে হেল্প ডেস্কে যোগাযোগ করুন।").catch(() => {});
        await tg.safeEditMessage(chatId, msgId, `❌ Rejected Bulk Request <code>${req.id}</code> (User <code>${req.user_id}</code>).`);
      } else if (data === "adm_bulk_users_menu") {
        const { results } = await db.d1.prepare("SELECT uid, name, username, extra FROM users WHERE extra LIKE '%\"bulk_enabled\":true%'").all();
        const rows = [];
        for (const r of results || []) {
          const ex = JSON.parse(r.extra || "{}");
          if (!ex.bulk_enabled) continue;
          rows.push([btn(`🟢 ${r.name || r.uid} (Limit: ${ex.bulk_limit || 0}${ex.bulk_cooldown_mins ? ` | ${ex.bulk_cooldown_mins}m` : ""})`, { callback_data: `adm_user_bulk|${r.uid}`, style: "primary" })]);
        }
        rows.push([btn("🔍 Search & Approve User (ID / @username)", { callback_data: "adm_search_user", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_users", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const txt = rows.length > 2
          ? `🟢 <b>Bulk Approved Users (${rows.length - 2})</b>\n\nTap a user to change their bulk limit or disable access:`
          : "🟢 <b>Bulk Approved Users</b>\n\n<i>No users approved for Bulk Numbers yet. Search a user to grant permission!</i>";
        await tg.safeEditMessage(chatId, msgId, txt, ikb(rows));
      } else if (data.startsWith("adm_all_users|")) {
        const page = Math.max(0, parseInt(data.split("|")[1] || "0", 10));
        const limit = 10, offset = page * limit;
        const [totalCnt, { results }] = await Promise.all([
          db.countUsers(),
          db.d1.prepare("SELECT uid, name, username, balance, extra FROM users ORDER BY joined DESC LIMIT ? OFFSET ?").bind(limit, offset).all(),
        ]);
        const rows = (results || []).map((r) => {
          const ex = JSON.parse(r.extra || "{}");
          return [btn(`${ex.banned ? "🚫" : "👤"} ${r.name || r.uid} (${r.uid}) • ৳${Number(r.balance || 0).toFixed(1)}`, { callback_data: `adm_view_user|${r.uid}` })];
        });
        const nav = [];
        if (page > 0) nav.push(btn("⬅️ Prev", { callback_data: `adm_all_users|${page - 1}`, style: "primary" }));
        if (offset + limit < totalCnt) nav.push(btn("➡️ Next", { callback_data: `adm_all_users|${page + 1}`, style: "primary" }));
        if (nav.length) rows.push(nav);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_users", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `👥 <b>All Users (${totalCnt})</b> — Page ${page + 1}`, ikb(rows));
      } else if (data === "adm_recent_users") {
        const { results } = await db.d1.prepare("SELECT uid, name, username, balance, extra FROM users ORDER BY last_seen DESC LIMIT 10").all();
        const rows = (results || []).map((r) => {
          const ex = JSON.parse(r.extra || "{}");
          return [btn(`${ex.banned ? "🚫" : "👤"} ${r.name || r.uid} (৳${Number(r.balance || 0).toFixed(1)})`, { callback_data: `adm_view_user|${r.uid}` })];
        });
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_users", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "📋 <b>Recent Users (Top 10)</b>", ikb(rows));
      } else if (data.startsWith("adm_view_user|")) {
        const tUid = data.split("|")[1];
        const [tu, wdTotal, recentWds] = await Promise.all([db.getUser(tUid), db.countWithdrawals(null, tUid), db.getWithdrawals(null, tUid, 3, 0)]);
        if (!tu) { await tg.safeEditMessage(chatId, msgId, "❌ User not found.", adminPanelKb(uid, env, walletConfig)); return new Response("OK"); }
        const stTxt = tu.banned ? "🚫 <b>BANNED</b>" : "🟢 <b>Active</b>";
        const customInfo = (tu.custom_global_rate != null || (tu.custom_rates && Object.keys(tu.custom_rates).length))
          ? `\n🎁 <b>VIP Rates:</b> ${tu.custom_global_rate != null ? `Global ৳${Number(tu.custom_global_rate).toFixed(2)} ` : ""}${Object.entries(tu.custom_rates || {}).map(([k, v]) => `${k}: ৳${Number(v).toFixed(2)}`).join(", ")}`
          : "";
        const bulkInfo = tu.bulk_enabled ? `\n🟢 <b>Bulk Access:</b> Approved (Max ${tu.bulk_limit || 0} numbers${tu.bulk_cooldown_mins ? ` / ${tu.bulk_cooldown_mins}m` : ""})` : `\n🔒 <b>Bulk Access:</b> Not Approved`;
        const walletsTxt = formatUserWalletsText(tu, walletConfig);
        const recentWdLines = recentWds.map((w) => {
          const acc = resolveWdAccount(w, tu) || "N/A";
          return `• ${formatWdStatusIcon(w.status)} ৳${Number(w.amount || 0).toFixed(2)} — ${escapeHtml(w.method)} (<code>${escapeHtml(acc)}</code>)`;
        });
        const msgTxt = `<blockquote>👤 <b>User Management</b>\n\n🆔 <b>ID:</b> <code>${tu.uid}</code>\n📛 <b>Name:</b> ${escapeHtml(tu.name)}\n🔗 <b>Username:</b> ${tu.username ? "@" + escapeHtml(tu.username) : "N/A"}\n💰 <b>Balance:</b> <b>৳${Number(tu.balance || 0).toFixed(2)} BDT</b>\n📌 <b>Status:</b> ${stTxt}${customInfo}${bulkInfo}\n\n💳 <b>Payment Wallets:</b>\n${walletsTxt}\n\n📜 <b>Recent Withdrawals (${wdTotal}):</b>\n${recentWdLines.length ? recentWdLines.join("\n") : "<i>None yet</i>"}</blockquote>`;
        const kb = ikb([
          [btn(`📜 Withdraw History (${wdTotal})`, { callback_data: `adm_user_wd_hist|${tu.uid}|0`, style: "primary" }), btn("🎁 Custom VIP Rate", { callback_data: `adm_user_reward|${tu.uid}`, style: "primary" })],
          [btn("➕ Add Balance", { callback_data: `adm_user_bal|add|${tu.uid}`, style: "success" }), btn("➖ Deduct Balance", { callback_data: `adm_user_bal|sub|${tu.uid}`, style: "primary" })],
          [btn(tu.bulk_enabled ? `🟢 Bulk: ON (${tu.bulk_limit || 0})` : "🔒 Enable Bulk", { callback_data: `adm_user_bulk|${tu.uid}`, style: tu.bulk_enabled ? "success" : "primary" }), btn("🔄 Reset Balance ৳0", { callback_data: `adm_user_zero_confirm|${tu.uid}`, style: "danger" })],
          [btn(tu.banned ? "✅ Unban User" : "🚫 Ban User", { callback_data: `adm_user_ban_confirm|${tu.uid}`, style: tu.banned ? "success" : "danger" }), btn("🔙 Back", { callback_data: "adm_menu_users", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, msgTxt, kb);
      } else if (data.startsWith("adm_user_wd_hist|")) {
        const [, tUid, pStr] = data.split("|");
        const view = await buildAdminWithdrawHistoryView(db, walletConfig, "all", parseInt(pStr, 10) || 0, tUid);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_user_bulk|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (!tu) return new Response("OK");
        const cdMins = Math.max(0, Number(tu.bulk_cooldown_mins || 0));
        const bRows = [
          [btn("✏️ Set Bulk Limit & Time", { callback_data: `adm_set_bulk_limit|${tUid}`, style: "success" })],
          [0, 5, 10].map((m) => btn(m === 0 ? "0m (None)" : `${m}m`, { callback_data: `adm_quick_bulk_cd|${tUid}|${m}`, style: cdMins === m ? "success" : "primary" })),
          [15, 30, 60].map((m) => btn(`${m}m`, { callback_data: `adm_quick_bulk_cd|${tUid}|${m}`, style: cdMins === m ? "success" : "primary" })),
          [btn(`⏱️ Custom Time (${cdMins}m)`, { callback_data: `adm_set_bulk_cd|${tUid}`, style: "primary" })],
        ];
        if (tu.bulk_enabled) bRows.push([btn("🚫 Disable Bulk Access", { callback_data: `adm_disable_bulk|${tUid}`, style: "danger" })]);
        bRows.push([btn("🔙 Back to User", { callback_data: `adm_view_user|${tUid}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const bTxt = `🟢 <b>Bulk Number Permission</b>\n\n👤 <b>User:</b> ${escapeHtml(tu.name)} (<code>${tUid}</code>)\n📌 <b>Status:</b> ${tu.bulk_enabled ? `🟢 Approved` : `🔴 Disabled`}\n📦 <b>Max Batch Limit:</b> ${tu.bulk_limit || 0} numbers\n⏱️ <b>Cooldown Interval:</b> ${cdMins > 0 ? `${cdMins} minute(s)` : "None (0m)"}\n\n<i>দ্রুত কুলডাউন টাইম সেট করতে নিচের মিনিট বাটনে ট্যাপ করুন অথবা Limit + Time সেট করুন:</i>`;
        await tg.safeEditMessage(chatId, msgId, bTxt, ikb(bRows));
      } else if (data.startsWith("adm_quick_bulk_cd|")) {
        const [, tUid, mStr] = data.split("|");
        const cdVal = Math.max(0, Math.min(1440, parseInt(mStr, 10) || 0));
        const tu = await db.getUser(tUid);
        if (!tu) return new Response("OK");
        tu.bulk_cooldown_mins = cdVal;
        await db.saveUser(tUid, tu);
        await tg.safeEditMessage(chatId, msgId, `✅ Cooldown for <code>${tUid}</code> (${escapeHtml(tu.name || tUid)}) set to <b>${cdVal > 0 ? `${cdVal} minute(s)` : "None (0m)"}</b>!`, ikb([[btn("🟢 Bulk Settings", { callback_data: `adm_user_bulk|${tUid}`, style: "primary" }), btn("👤 View User", { callback_data: `adm_view_user|${tUid}` })]]));
      } else if (data.startsWith("adm_set_bulk_limit|")) {
        const tUid = data.split("|")[1], u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_set_bulk_limit", target_uid: tUid }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🟢 Enter max Bulk Number limit &amp; cooldown minutes for user <code>${tUid}</code>:\n\n• <b>Limit + Minutes:</b> <code>30 10</code> (Max 30 numbers every 10 mins)\n• <b>Limit only:</b> <code>30</code>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_set_bulk_cd|")) {
        const tUid = data.split("|")[1], u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_set_bulk_cd", target_uid: tUid }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `⏱️ Enter cooldown interval (in minutes) between bulk batches for user <code>${tUid}</code> (e.g. <code>10</code>, or <code>0</code> for no cooldown):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_disable_bulk|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (tu) {
          tu.bulk_enabled = false;
          tu.bulk_limit = 0;
          await db.saveUser(tUid, tu);
        }
        await tg.safeEditMessage(chatId, msgId, `🚫 Bulk Number access disabled for user <code>${tUid}</code>.`, ikb([[btn("👤 View User", { callback_data: `adm_view_user|${tUid}` }), btn("🟢 Bulk List", { callback_data: "adm_bulk_users_menu" })]]));
      } else if (data === "adm_reward_menu") {
        const refPct = Number(walletConfig.referral_percent ?? 5);
        const kb = ikb([
          [btn("🌐 All Users Service Rates", { callback_data: "adm_rate_settings", style: "success" })],
          [btn("👤 Specific User Rewards (VIP List)", { callback_data: "adm_vip_users_menu", style: "primary" })],
          [btn("💎 Claim Bonus Settings", { callback_data: "adm_bonus_menu", style: "primary" })],
          [btn(`👥 Referral Commission: ${refPct}%`, { callback_data: "adm_set_ref_pct", style: "primary" })],
          [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, "🎁 <b>Reward Management</b>\n\nSet global service rewards, VIP user rewards, Claim Bonus, or referral commission %:", kb);
      } else if (data === "adm_bonus_menu") {
        const view = adminBonusSettingsView(walletConfig, 0);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_bonus_page|")) {
        const pg = parseInt(data.split("|")[1], 10) || 0;
        const view = adminBonusSettingsView(walletConfig, pg);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_bonus_toggle") {
        const cfg = getClaimBonusConfig(walletConfig);
        cfg.enabled = !cfg.enabled;
        await saveClaimBonusConfig(db, walletConfig, cfg);
        const view = adminBonusSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_bonus_add_tier") {
        const cfg = getClaimBonusConfig(walletConfig);
        if (cfg.tiers.length >= 100) {
          await tg.sendMessage(chatId, "⚠️ Maximum 100 bonus periods allowed.");
          return new Response("OK");
        }
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bonus_add_tier" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `➕ Send <b>Required OTPs</b> and <b>Reward (BDT)</b> for new <b>Target #${cfg.tiers.length + 1}</b>:\n\nExample: <code>4000 40</code>\n\nSend /cancel to abort.`);
      } else if (data === "adm_bonus_del_tier") {
        const cfg = getClaimBonusConfig(walletConfig);
        if (cfg.tiers.length <= 1) {
          await tg.sendMessage(chatId, "⚠️ Minimum 1 bonus period is required.");
          return new Response("OK");
        }
        cfg.tiers.pop();
        await saveClaimBonusConfig(db, walletConfig, cfg);
        const view = adminBonusSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_bonus_reset_5") {
        const cfg = getClaimBonusConfig(walletConfig);
        await saveClaimBonusConfig(db, walletConfig, { enabled: cfg.enabled, tiers: DEFAULT_BONUS_TIERS.map((t) => ({ ...t })) });
        const view = adminBonusSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_bonus_bulk_edit") {
        const cfg = getClaimBonusConfig(walletConfig);
        const curExample = cfg.tiers.map((t) => `${t.required_otps} ${t.reward_bdt}`).join("\n");
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bonus_bulk_edit" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `⚡ <b>Quick Edit All Periods</b>\n\nপ্রতিটি লাইনে <code>OTPs Bonus</code> লিখে সেন্ড করুন (১ থেকে ১০টি লাইন):\n\n<pre>${curExample}</pre>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_bonus_tier|")) {
        const idx = parseInt(data.split("|")[1], 10);
        const view = adminBonusTierDetailView(walletConfig, isNaN(idx) ? 0 : idx);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_bonus_del_idx|")) {
        const cfg = getClaimBonusConfig(walletConfig);
        if (cfg.tiers.length <= 1) {
          await tg.sendMessage(chatId, "⚠️ Minimum 1 bonus period is required.");
          return new Response("OK");
        }
        const rawIdx = parseInt(data.split("|")[1], 10);
        const idx = Math.max(0, Math.min(cfg.tiers.length - 1, isNaN(rawIdx) ? 0 : rawIdx));
        cfg.tiers.splice(idx, 1);
        await saveClaimBonusConfig(db, walletConfig, cfg);
        const view = adminBonusSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_bonus_edit_otp|")) {
        const cfg = getClaimBonusConfig(walletConfig);
        const rawIdx = parseInt(data.split("|")[1], 10);
        const idx = Math.max(0, Math.min(cfg.tiers.length - 1, isNaN(rawIdx) ? 0 : rawIdx));
        const curTier = cfg.tiers[idx];
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bonus_edit_otp", tier_idx: idx }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🎯 Send new <b>Required OTPs</b> for <b>Target ${idx + 1}</b> (Current: <b>${curTier.required_otps}</b>):\n\nExample: <code>300</code>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_bonus_edit_bdt|")) {
        const cfg = getClaimBonusConfig(walletConfig);
        const rawIdx = parseInt(data.split("|")[1], 10);
        const idx = Math.max(0, Math.min(cfg.tiers.length - 1, isNaN(rawIdx) ? 0 : rawIdx));
        const curTier = cfg.tiers[idx];
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bonus_edit_bdt", tier_idx: idx }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `💰 Send new <b>Bonus Amount (BDT)</b> for <b>Target ${idx + 1}</b> (Current: <b>৳${curTier.reward_bdt.toFixed(2)}</b>):\n\nExample: <code>15</code>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_bonus_edit_tier|")) {
        const cfg = getClaimBonusConfig(walletConfig);
        const rawIdx = parseInt(data.split("|")[1], 10);
        const idx = Math.max(0, Math.min(cfg.tiers.length - 1, isNaN(rawIdx) ? 0 : rawIdx));
        const curTier = cfg.tiers[idx];
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_bonus_edit_tier", tier_idx: idx }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `⚡ Edit <b>Target ${idx + 1}</b> (Current: <b>${curTier.required_otps} OTPs → ৳${curTier.reward_bdt.toFixed(2)}</b>)\n\nSend <b>OTPs Bonus</b> (e.g. <code>200 6</code>) or send only <b>OTPs</b> (e.g. <code>200</code>).\n\nSend /cancel to abort.`);
      } else if (data === "adm_set_ref_pct") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_ref_pct" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `👥 Enter new <b>Referral Commission %</b> (current: <b>${Number(walletConfig.referral_percent ?? 5)}%</b>, e.g. <code>5</code>):\n\nSend /cancel to abort.`);
      } else if (data === "adm_vip_users_menu") {
        const { results } = await db.d1.prepare("SELECT uid, name, username, extra FROM users WHERE extra LIKE '%custom_rates%' OR extra LIKE '%custom_global_rate%'").all();
        const vipRows = [];
        for (const r of results || []) {
          const ex = JSON.parse(r.extra || "{}");
          const hasGlobal = ex.custom_global_rate !== undefined && ex.custom_global_rate !== null;
          const hasSvc = ex.custom_rates && Object.keys(ex.custom_rates).length > 0;
          if (!hasGlobal && !hasSvc) continue;
          const rateSummary = hasGlobal ? `৳${Number(ex.custom_global_rate).toFixed(2)}` : Object.entries(ex.custom_rates).map(([k, v]) => `${k}:${v}`).join(", ");
          vipRows.push([
            btn(`🌟 ${r.name || r.uid} (${rateSummary})`, { callback_data: `adm_user_reward|${r.uid}`, style: "primary" }),
          ]);
        }
        vipRows.push([btn("🔍 Search & Add VIP User (ID / @username)", { callback_data: "adm_search_user", style: "success" })]);
        vipRows.push([btn("🔙 Back", { callback_data: "adm_reward_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const txt = vipRows.length > 2
          ? `👤 <b>Specific User Rewards (${vipRows.length - 2} VIP Users)</b>\n\nTap a user to view, edit, or remove from VIP:`
          : "👤 <b>Specific User Rewards</b>\n\n<i>No VIP custom rewards set yet. Tap Search below to add a user!</i>";
        await tg.safeEditMessage(chatId, msgId, txt, ikb(vipRows));
      } else if (data.startsWith("adm_user_reward|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (!tu) return new Response("OK");
        const rows = Object.keys(platforms).map((svc) => {
          const cur = tu.custom_rates?.[svc] ?? tu.custom_global_rate;
          const tag = tu.custom_rates?.[svc] != null ? `VIP: ৳${Number(tu.custom_rates[svc]).toFixed(2)}` : `Default: ৳${Number(walletConfig.service_rates?.[svc]?.global ?? 0.5).toFixed(2)}`;
          return [btn(`${getDefaultServiceNormalIcon(svc, platforms)} ${svc} (${tag})`, { callback_data: `adm_u_rate_svc|${tUid}|${svc}` })];
        });
        rows.push([btn(`🌍 All Services Override (${tu.custom_global_rate != null ? "৳" + Number(tu.custom_global_rate).toFixed(2) : "Not Set"})`, { callback_data: `adm_u_rate_global|${tUid}`, style: "success" })]);
        rows.push([btn("🗑️ Remove from VIP (Reset to Default)", { callback_data: `adm_u_rate_reset|${tUid}`, style: "danger" })]);
        rows.push([btn("🔙 Back to VIP List", { callback_data: "adm_vip_users_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `🎁 <b>Custom Rewards for <code>${tUid}</code> (${escapeHtml(tu.name)})</b>\n\nSelect a service to set a custom BDT rate for this user:`, ikb(rows));
      } else if (data.startsWith("adm_u_rate_svc|")) {
        const [, tUid, svc] = data.split("|"), u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_u_rate_svc", target_uid: tUid, service: svc }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🎁 Enter custom <b>${escapeHtml(svc)}</b> reward rate (in BDT) for user <code>${tUid}</code> (or /cancel):`);
      } else if (data.startsWith("adm_u_rate_global|")) {
        const tUid = data.split("|")[1], u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_u_rate_global", target_uid: tUid }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🌍 Enter custom global reward rate (in BDT) for ALL services for user <code>${tUid}</code> (or /cancel):`);
      } else if (data.startsWith("adm_u_rate_reset|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (tu) { delete tu.custom_rates; delete tu.custom_global_rate; await db.saveUser(tUid, tu); }
        await tg.safeEditMessage(chatId, msgId, `✅ Reset custom rewards for <code>${tUid}</code> to default global rates.`, ikb([[btn("👥 VIP List", { callback_data: "adm_vip_users_menu" }), btn("👤 View User", { callback_data: `adm_view_user|${tUid}` })]]));
      } else if (data.startsWith("adm_user_bal|")) {
        const [, mode, tUid] = data.split("|"), u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_user_bal", mode, target_uid: tUid }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `💰 Enter BDT amount to ${mode === "add" ? "<b>ADD</b> to" : "<b>DEDUCT</b> from"} user <code>${tUid}</code> (or /cancel):`);
      } else if (data.startsWith("adm_user_zero_confirm|")) {
        const tUid = data.split("|")[1];
        const kb = ikb([
          [btn("✅ Yes, Set Balance to ৳0", { callback_data: `adm_user_zero|${tUid}`, style: "danger" })],
          [btn("🔙 Cancel", { callback_data: `adm_view_user|${tUid}`, style: "primary" })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `⚠️ Reset balance of user <code>${tUid}</code> to <b>৳0.00 BDT</b>?`, kb);
      } else if (data.startsWith("adm_user_zero|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (tu) { tu.balance = 0; await db.saveUser(tUid, tu); }
        await tg.safeEditMessage(chatId, msgId, `✅ Balance of <code>${tUid}</code> reset to <b>৳0.00 BDT</b>.`, ikb([[btn("👤 View User", { callback_data: `adm_view_user|${tUid}` })]]));
      } else if (data.startsWith("adm_user_ban_confirm|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (!tu) return new Response("OK");
        const actLabel = tu.banned ? "Unban" : "Ban";
        const kb = ikb([
          [btn(`✅ Yes, ${actLabel} User`, { callback_data: `adm_user_ban_toggle|${tUid}`, style: tu.banned ? "success" : "danger" })],
          [btn("🔙 Cancel", { callback_data: `adm_view_user|${tUid}`, style: "primary" })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `⚠️ <b>Confirm ${actLabel}</b>\n\nAre you sure you want to <b>${actLabel.toLowerCase()}</b> user <code>${tUid}</code> (${escapeHtml(tu.name)})?`, kb);
      } else if (data.startsWith("adm_user_ban_toggle|")) {
        const tUid = data.split("|")[1], tu = await db.getUser(tUid);
        if (tu) {
          tu.banned = !tu.banned;
          await db.saveUser(tUid, tu);
          await tg.safeEditMessage(chatId, msgId, `${tu.banned ? "🚫 Banned" : "✅ Unbanned"} user <code>${tUid}</code>.`, ikb([[btn("👤 View User", { callback_data: `adm_view_user|${tUid}` })]]));
        }
      } else if (data === "adm_menu_numbers") {
        const holdM = Math.round(getHoldSeconds(walletConfig) / 60);
        const snOn = walletConfig.stock_notify_enabled !== false;
        const numLimit = getCountryNumberLimit(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `📱 <b>Numbers Management</b>\n\n🔢 <b>Numbers Per Click:</b> <b>${numLimit}</b> number(s)\n⏳ <b>Current Hold Time:</b> ${holdM} minute(s)\n🔔 <b>Auto Stock Notify All Users:</b> ${snOn ? "ON ✅" : "OFF ❌"}`, numbersMenuKb(walletConfig));
      } else if (data === "adm_num_limit_menu") {
        const curLim = getCountryNumberLimit(walletConfig);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_num_limit" }; await db.saveUser(uid, u); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🔢 <b>Numbers Per Click Setup</b>\n\n• <b>Current:</b> <b>${curLim}</b> number(s) per Get Number / Change click\n\nইউজার যখন <b>Get Number</b> বাটনে ক্লিক করে দেশ নির্বাচন করবে, একসাথে কয়টি নাম্বার যাবে তা নিচের বাটন থেকে বাছাই করুন অথবা নিজের সংখ্যা লিখে পাঠান (১–২০, বাতিল করতে /cancel):`,
          ikb([
            [1, 2, 3].map((v) => btn(`${v === curLim ? "✅ " : ""}${v} Number${v > 1 ? "s" : ""}`, { callback_data: `adm_num_limit_val|${v}`, style: v === curLim ? "success" : "primary" })),
            [4, 5].map((v) => btn(`${v === curLim ? "✅ " : ""}${v} Numbers`, { callback_data: `adm_num_limit_val|${v}`, style: v === curLim ? "success" : "primary" })),
            [btn("✏️ Custom Number", { callback_data: "adm_set_num_limit", style: "primary" }), btn("🔙 Back", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data.startsWith("adm_num_limit_val|")) {
        const val = Math.max(1, Math.min(20, parseInt(data.split("|")[1], 10) || 2));
        walletConfig.default_number_limit = val;
        walletConfig.num_limit_explicit = true;
        await db.saveWalletConfig(walletConfig);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ <b>Numbers Per Click Updated!</b>\n\nএখন থেকে ইউজার <b>Get Number</b>-এ ক্লিক করলে একসাথে <b>${val}টি নাম্বার</b> পাবে।`,
          ikb([[btn("🔢 Change Again", { callback_data: "adm_num_limit_menu", style: "primary" }), btn("📱 Numbers Management", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_set_num_limit") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_num_limit" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🔢 Enter how many numbers a user receives per click (current: <b>${getCountryNumberLimit(walletConfig)}</b>, enter <code>1</code>–<code>20</code> or /cancel):`);
      } else if (data === "adm_toggle_stock_notify") {
        walletConfig.stock_notify_enabled = !(walletConfig.stock_notify_enabled !== false);
        await db.saveWalletConfig(walletConfig);
        const holdM = Math.round(getHoldSeconds(walletConfig) / 60);
        const snOn = walletConfig.stock_notify_enabled !== false;
        await tg.safeEditMessage(chatId, msgId, `📱 <b>Numbers Management</b>\n\n🔔 Auto Stock Notification turned <b>${snOn ? "ON ✅" : "OFF ❌"}</b>!\n🔢 <b>Numbers Per Click:</b> <b>${getCountryNumberLimit(walletConfig)}</b>\n⏳ <b>Current Hold Time:</b> ${holdM} minute(s)`, numbersMenuKb(walletConfig));
      } else if (data === "adm_set_hold_time") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_hold_time" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `⏳ Enter new <b>Number Hold Time</b> in minutes (current: <b>${Math.round(getHoldSeconds(walletConfig) / 60)}M</b>, e.g. <code>30</code> or <code>60</code>):\n\nSend /cancel to abort.`);
      }
      else if (data === "adm_countries_menu") {
        const view = adminManageCountriesView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_mgr_world|")) {
        const reqPage = parseInt(data.split("|")[1], 10) || 0;
        const catalog = getWorldCountriesCatalog(walletConfig);
        const view = buildWorldCountriesPickerView("manage", "", "", catalog, reqPage, walletConfig);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.add_num_ctx = { mode: "manage", svc: "", prov: "", codes: view.codes, worldPage: view.curPage, searchQuery: "" };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_cty_manage|")) {
        const code = data.slice("adm_cty_manage|".length);
        const cObj = (walletConfig.custom_countries || []).find((c) => String(c.code) === String(code));
        const curName = cObj?.name || getCountryButtonLabel(code);
        const extras = getCountryExtrasList(walletConfig, code);
        const kb = ikb([
          [btn(`🏷️ Manage Extras (${extras.length})`, { callback_data: `adm_cty_extras|${code}`, style: "primary" }), btn("✏️ Edit Name & Icon", { callback_data: `adm_edit_cty|${code}`, style: "success" })],
          [btn("🗑️ Delete Country", { callback_data: `adm_del_country|${code}`, style: "danger" }), btn("🔙 Back", { callback_data: "adm_countries_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `🌍 <b>Manage Country</b>\n\n• <b>Display Name:</b> ${escapeHtml(curName)}\n• <b>Key:</b> <code>${escapeHtml(code)}</code>\n• <b>Saved Extras:</b> ${extras.length ? extras.map((x) => `<code>${escapeHtml(x)}</code>`).join(", ") : "<i>None</i>"}`, kb);
      } else if (data.startsWith("adm_cty_extras|")) {
        const code = data.slice("adm_cty_extras|".length);
        const view = buildManageCountryExtrasView(code, walletConfig);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.add_num_ctx = { ...(u.add_num_ctx || {}), mode: "manage_extras", countryBase: code, extraList: view.extras };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_cty_extra_add|")) {
        const code = data.slice("adm_cty_extra_add|".length);
        const entry = getCountryEntryLabel(code, walletConfig);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_extra_add", mode: "manage", countryBase: code, service: "", provider: "" };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `🏷️ <b>${escapeHtml(entry.display)}</b>-এর জন্য Extra নাম লিখুন (যেমন <code>High</code> বা একাধিক হলে কমা দিয়ে <code>High, Low</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_cty_extra_del|")) {
        const parts = data.split("|");
        const hasCode = parts.length >= 3;
        const expCode = hasCode ? normalizeExtraBaseCode(parts[1]) : "";
        const idx = parseInt(hasCode ? parts[2] : parts[1], 10);
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const code = expCode || normalizeExtraBaseCode(ac.countryBase);
        const freshExtras = code ? getCountryExtrasList(walletConfig, code) : [];
        const exName = freshExtras[idx] || ac.extraList?.[idx];
        if (!code || !exName) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", adminManageCountriesView(walletConfig).kb); return new Response("OK"); }
        removeCountryExtraConfig(walletConfig, code, exName);
        await db.saveWalletConfig(walletConfig);
        const view = buildManageCountryExtrasView(code, walletConfig);
        u.add_num_ctx = { ...ac, countryBase: code, extraList: view.extras };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_edit_cty|")) {
        const code = data.slice("adm_edit_cty|".length);
        const u = await db.getUser(uid);
        if (u) { u.pending_action = { action: "adm_edit_cty", code }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ Send new <b>Name &amp; Icon</b> for <code>${escapeHtml(code)}</code> (e.g. <code>🇮🇹 Italy Milan V1</code>):\n\nSend /cancel to abort.`);
      } else if (data === "adm_add_country") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_add_country" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "🌍 Send a <b>Country Name</b> (with optional icon) or <b>Country Code</b>:\n\n• <code>🇮🇹 Italy</code> (Name + Icon only)\n• <code>Italy VIP</code> (Name only)\n• <code>324 | 🇮🇹 Italy</code> (Code + Name)\n• <code>880</code> (Code only)\n\nSend /cancel to abort.");
      } else if (data.startsWith("adm_del_country|")) {
        const code = data.slice("adm_del_country|".length);
        walletConfig.custom_countries = (walletConfig.custom_countries || []).filter((c) => String(c.code) !== String(code));
        if (Array.isArray(walletConfig.selected_add_countries)) {
          walletConfig.selected_add_countries = walletConfig.selected_add_countries.filter((c) => String(c) !== String(code));
        }
        await db.saveWalletConfig(walletConfig);
        const view = adminManageCountriesView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `✅ Removed country <code>${escapeHtml(code)}</code>.\n\n${view.text}`, view.kb);
      }
      else if (data === "adm_menu_stats") await tg.safeEditMessage(chatId, msgId, "📊 <b>Traffic & Stats</b>", ikb([[btn("📊 Stats", { callback_data: "adm_stats" }), btn("🔍 Search User", { callback_data: "adm_search_user" })], [btn("⚡ Traffic Speed Settings", { callback_data: "adm_traffic_speed_menu", style: "success" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", style: "primary" })], [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      else if (data === "adm_traffic_speed_menu") {
        const au = await db.getUser(uid); if (au?.pending_action?.action === "adm_set_traffic_speed") { au.pending_action = null; await db.saveUser(uid, au); }
        const { windowMins, fastMin, medMin } = getTrafficSpeedConfig(walletConfig);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `⚡ <b>Live Traffic Speed Settings</b>\n\n`
          + `প্রতি <b>${windowMins} মিনিটে</b> আসা OTP সংখ্যার ওপর ভিত্তি করে <b>Nexor Traffic</b>-এ স্পিড দেখাবে:\n\n`
          + `• ⏱️ <b>Time Window:</b> <b>${windowMins} minute(s)</b>\n`
          + `• 🟢 <b>⚡ Fast:</b> <b>${fastMin}+ OTPs</b>\n`
          + `• 🔵 <b>⚡ Medium:</b> <b>${medMin}${medMin < fastMin - 1 ? ` – ${fastMin - 1}` : ""} OTP(s)</b>\n`
          + `• 🟡 <b>⚡ Slow:</b> <b>${medMin <= 1 ? "—" : (medMin === 2 ? "1 OTP" : `1 – ${medMin - 1} OTPs`)}</b>\n\n`
          + `<i>যেকোনো বাটনে ট্যাপ করে ইউজার সংখ্যা অনুযায়ী স্পিড লিমিট বদলাতে পারবেন:</i>`,
          ikb([
            [btn(`🟢 Fast (${fastMin}+ OTP)`, { callback_data: "adm_ts_set|fast", style: "success" }), btn(`🔵 Medium (${medMin}+ OTP)`, { callback_data: "adm_ts_set|med", style: "primary" })],
            [btn(`⏱️ Window (${windowMins}m)`, { callback_data: "adm_ts_set|window", style: "primary" }), btn("🔄 Reset Default", { callback_data: "adm_ts_reset", style: "danger" })],
            [btn("🔙 Back", { callback_data: "adm_menu_stats", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data.startsWith("adm_ts_set|")) {
        const field = data.split("|")[1];
        const { windowMins, fastMin, medMin } = getTrafficSpeedConfig(walletConfig);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_traffic_speed", field }; await db.saveUser(uid, u); }
        const curVal = field === "window" ? windowMins : (field === "fast" ? fastMin : medMin);
        const title = field === "window" ? "⏱️ Time Window (Minutes)" : (field === "fast" ? "🟢 ⚡ Fast Threshold (Min OTPs)" : "🔵 ⚡ Medium Threshold (Min OTPs)");
        const presets = field === "window" ? [5, 10, 15, 20, 30, 60, 120, 240] : (field === "fast" ? [4, 6, 10, 15, 25, 40] : [2, 3, 5, 8, 12, 20]);
        const presetRows = field === "window"
          ? [presets.slice(0, 4), presets.slice(4)]
          : [presets.slice(0, 3), presets.slice(3)];
        await tg.safeEditMessage(
          chatId,
          msgId,
          `${title}\n\n• <b>Current:</b> <b>${curVal}${field === "window" ? "m" : "+ OTP"}</b>\n\nনিচের বাটন থেকে বাছাই করুন অথবা <b>✏️ Custom</b> চেপে / সরাসরি সংখ্যা লিখে পাঠান (বাতিল করতে /cancel):`,
          ikb([
            ...presetRows.map((row) => row.map((v) => btn(field === "window" ? `${v}m` : `${v}+`, { callback_data: `adm_ts_val|${field}|${v}`, style: v === curVal ? "success" : "primary" }))),
            [btn(field === "window" ? "✏️ Custom (মিনিট লিখুন)" : "✏️ Custom (সংখ্যা লিখুন)", { callback_data: `adm_ts_custom|${field}`, style: "primary" })],
            [btn("🔙 Back", { callback_data: "adm_traffic_speed_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data.startsWith("adm_ts_custom|")) {
        const field = data.split("|")[1] || "window";
        const u = await db.getFreshUser(uid);
        if (u) { u.pending_action = { action: "adm_set_traffic_speed", field }; await db.saveUser(uid, u); }
        const hint = field === "window"
          ? "⏱️ <b>Custom Time Window (Minutes)</b> লিখুন (১ থেকে ১৪৪০ মিনিট):\n\nযেমন: <code>90</code>, <code>120</code>, <code>180</code>, <code>240</code> বা <code>360</code>\nবাতিল করতে /cancel দিন।"
          : `✏️ <b>Custom ${field === "fast" ? "Fast" : "Medium"} OTP Threshold</b> লিখে পাঠান (যেমন <code>6</code> বা <code>10</code>):\nবাতিল করতে /cancel দিন।`;
        await tg.sendMessage(chatId, hint);
      } else if (data.startsWith("adm_ts_val|")) {
        const [, field, rawV] = data.split("|");
        const val = Math.max(1, Math.round(parseFloat(rawV) || 1));
        if (field === "window") { const wv = Math.min(1440, val); walletConfig.live_traffic_window = wv; walletConfig.live_traffic_minutes = wv; walletConfig.ts_window_explicit = true; walletConfig.ts_window_60_init = true; }
        else if (field === "fast") {
          walletConfig.live_traffic_fast = Math.max(2, val);
          if (Number(walletConfig.live_traffic_med ?? 3) >= walletConfig.live_traffic_fast) walletConfig.live_traffic_med = Math.max(1, walletConfig.live_traffic_fast - 1);
        } else if (field === "med") {
          const fastMin = Math.max(2, Number(walletConfig.live_traffic_fast ?? 6));
          walletConfig.live_traffic_med = Math.max(1, Math.min(fastMin - 1, val));
        }
        await db.saveWalletConfig(walletConfig);
        globalThis._trafficApiCache = null;
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        const cfg = getTrafficSpeedConfig(walletConfig);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ <b>Traffic Speed Updated!</b>\n\n• ⏱️ <b>Window:</b> ${cfg.windowMins}m\n• 🟢 <b>Fast:</b> ${cfg.fastMin}+ OTP\n• 🔵 <b>Medium:</b> ${cfg.medMin}${cfg.medMin < cfg.fastMin - 1 ? `–${cfg.fastMin - 1}` : ""} OTP\n• 🟡 <b>Slow:</b> ${cfg.medMin <= 1 ? "—" : (cfg.medMin === 2 ? "1" : `1–${cfg.medMin - 1}`)} OTP`,
          ikb([[btn("⚡ Traffic Speed Settings", { callback_data: "adm_traffic_speed_menu", style: "success" }), btn("🔙 Traffic & Stats", { callback_data: "adm_menu_stats", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_ts_reset") {
        walletConfig.live_traffic_window = 60;
        walletConfig.ts_window_explicit = true;
        walletConfig.ts_window_60_init = true;
        walletConfig.live_traffic_fast = 6;
        walletConfig.live_traffic_med = 3;
        await db.saveWalletConfig(walletConfig);
        globalThis._trafficApiCache = null;
        await tg.safeEditMessage(chatId, msgId, `✅ Traffic speed settings reset to default:\n\n• ⏱️ Window: <b>60m</b> • 🟢 Fast: <b>6+</b> • 🔵 Medium: <b>3–5</b> • 🟡 Slow: <b>1–2</b>`, ikb([[btn("⚡ Traffic Speed Settings", { callback_data: "adm_traffic_speed_menu", style: "success" })]]));
      }
      else if (data === "adm_lb_settings_menu") {
        const pCtx = {};
        await checkAndAutoPayoutLeaderboard(db, tg, pCtx).catch(() => {});
        const lb = pCtx.lb || await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const now = nowTs();
        const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
        const todayStats = lb.daily_stats?.[todayKey] || {};
        const todayOtps = Math.max(
          Object.values(todayStats).reduce((s, v) => s + Number(v || 0), 0),
          Object.values(lb.daily_service_payouts?.[todayKey] || {}).reduce((s, d) => s + Number(d?.otps || 0), 0)
        );
        const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
        const autoPct = cfg.auto_pool_percent;
        const todayShare = calcAutoPoolShare(todayPayout, autoPct);
        const liveTimeStr = formatLiveTime12h(cfg.auto_live_time);
        const liveStateTxt = cfg.bonus_pool > 0
          ? `${fmtDualCurrency(cfg.bonus_pool, "BDT", walletConfig)} (${(lb.settings?.pool_set_day === todayKey && lb.settings?.pool_source === "manual") ? "Manual" : `${liveTimeStr} Auto`})`
          : `⏳ ${escapeHtml(cfg.pending_text)} (Live ${liveTimeStr} BD)`;
        const topSorted = Object.entries(todayStats).filter(([, c]) => Number(c) > 0).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 10);
        const topUserMap = await db.getUsersBatch(topSorted.map(([uId]) => uId));
        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
        const minReq = Number(cfg.min_otps_for_bonus || 0);
        const top10Lines = topSorted.map(([uId, cnt], i) => {
          const uName = topUserMap.get(String(uId))?.name || `User_${String(uId).slice(-4)}`;
          const p = i < 5 ? Number(cfg.rank_percents[i] || 0) : 0;
          const elig = minReq <= 0 || Number(cnt || 0) >= minReq;
          const bTag = i < 5 ? (elig ? (` → <b>${p}%</b>` + (cfg.bonus_pool > 0 ? ` (৳${((cfg.bonus_pool * p) / 100).toFixed(2)})` : "")) : ` → 🔒 <i>(&lt;${minReq} OTP)</i>`) : "";
          return `${medals[i]} <b>${escapeHtml(uName)}</b> — ${cnt} OTPs${bTag}`;
        });
        const pctSummary = cfg.rank_percents.map((p, i) => `${i + 1}:${p}%`).join(" • ");
        const kb = ikb([
          [
            btn(`💰 Bonus Pool (${cfg.bonus_pool > 0 ? "৳" + cfg.bonus_pool.toFixed(0) : "Pending"})`, { callback_data: "adm_lb_pool_menu", style: "success" }),
            btn("✏️ Custom Bonus (৳)", { callback_data: "adm_lb_set_pool", style: "primary" }),
          ],
          [
            btn("🏆 Top 5 % (1–5)", { callback_data: "adm_lb_pcts_menu", style: "primary" }),
            btn(`⚙️ Auto ${autoPct}% (${liveTimeStr})`, { callback_data: "adm_lb_auto_menu", style: "primary" }),
          ],
          [
            btn(`🎯 Min OTP (${minReq > 0 ? minReq : "OFF"})`, { callback_data: "adm_lb_min_otp_menu", style: "primary" }),
            btn(cfg.enabled ? "🟢 Status: ON" : "🔴 Status: OFF", { callback_data: "adm_lb_toggle", style: cfg.enabled ? "success" : "danger" }),
          ],
          [
            btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
          ],
        ]);
        const subStatusLine = cfg.bonus_pool > 0 ? `\n  <i>⏳ ${escapeHtml(cfg.counting_text)}</i>` : "";
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🏆 <b>Leaderboard Manage</b> <i>(24h • Top 10 • Top 5 Bonus)</i>\n\n`
          + `• <b>Active Pool:</b> ${liveStateTxt}${subStatusLine}\n`
          + `• <b>Today OTPs:</b> <b>${todayOtps}</b> • <b>Paid:</b> ${fmtDualCurrency(todayPayout, "BDT", walletConfig)}\n`
          + `• <b>Today ${autoPct}% Pool Calc:</b> ${fmtDualCurrency(todayShare, "BDT", walletConfig)}\n`
          + `• <b>Min OTP for Bonus:</b> <b>${minReq > 0 ? `${minReq} OTPs/day` : "No Limit"}</b>\n`
          + `• <b>Top 5 Split:</b> <code>${pctSummary}</code>\n\n`
          + `<b>👥 Today Top 10 (Live 24h):</b>\n${top10Lines.length ? top10Lines.join("\n") : "<i>No OTP activity today yet.</i>"}`,
          kb
        );
      } else if (data === "adm_lb_pcts_menu") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const totalPct = Number(cfg.rank_percents.reduce((s, p) => s + Number(p || 0), 0).toFixed(2));
        const icons = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
        const lines = cfg.rank_percents.map((p, i) => {
          const amtTxt = cfg.bonus_pool > 0 ? ` → <b>৳${((cfg.bonus_pool * p) / 100).toFixed(2)}</b>` : "";
          return `${icons[i]} <b>Rank #${i + 1}:</b> <b>${p}%</b>${amtTxt}`;
        }).join("\n");
        const warnTxt = Math.abs(totalPct - 100) > 0.01 ? `\n⚠️ <i>মোট ${totalPct}% হয়েছে — সাধারণত ১০০% রাখা ভালো।</i>` : "";
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🏆 <b>Top 5 Bonus % Setup</b>\n\n${lines}\n\n📊 <b>Total:</b> <b>${totalPct}%</b>${warnTxt}\n\n<i>যেকোনো পজিশনের (১–৫) বাটনে ট্যাপ করে সহজেই % পরিবর্তন করুন:</i>`,
          ikb([
            [
              btn(`1️⃣ #1 (${cfg.rank_percents[0]}%)`, { callback_data: "adm_lb_edit_rank_pct|0", style: "primary" }),
              btn(`2️⃣ #2 (${cfg.rank_percents[1]}%)`, { callback_data: "adm_lb_edit_rank_pct|1", style: "primary" }),
              btn(`3️⃣ #3 (${cfg.rank_percents[2]}%)`, { callback_data: "adm_lb_edit_rank_pct|2", style: "primary" }),
            ],
            [
              btn(`4️⃣ #4 (${cfg.rank_percents[3]}%)`, { callback_data: "adm_lb_edit_rank_pct|3", style: "primary" }),
              btn(`5️⃣ #5 (${cfg.rank_percents[4]}%)`, { callback_data: "adm_lb_edit_rank_pct|4", style: "primary" }),
            ],
            [
              btn("🔄 Default (40/30/20/6/4)", { callback_data: "adm_lb_reset_pcts", style: "success" }),
              btn("✏️ Set All 5", { callback_data: "adm_lb_set_pcts", style: "primary" }),
            ],
            [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data.startsWith("adm_lb_edit_rank_pct|")) {
        const idx = Math.max(0, Math.min(4, parseInt(data.split("|")[1], 10) || 0));
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const curP = cfg.rank_percents[idx] ?? 0;
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_edit_rank_pct", rank_idx: idx }; await db.saveUser(uid, u); }
        const presets = idx === 0 ? [50, 40, 35, 30, 25] : idx === 1 ? [35, 30, 25, 20, 15] : idx === 2 ? [25, 20, 15, 10, 8] : [15, 10, 6, 5, 4];
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🏅 <b>Set Rank #${idx + 1} Bonus %</b>\n\n• <b>Current:</b> <b>${curP}%</b>\n\nনিচের বাটন থেকে সরাসরি বাছাই করুন অথবা <b>✏️ Custom %</b> চেপে/লিখে পাঠান (যেমন <code>${curP}</code>)। বাতিল করতে /cancel।`,
          ikb([
            presets.slice(0, 3).map((v) => btn(`${v}%`, { callback_data: `adm_lb_set_rank_val|${idx}|${v}`, style: v === curP ? "success" : "primary" })),
            presets.slice(3).map((v) => btn(`${v}%`, { callback_data: `adm_lb_set_rank_val|${idx}|${v}`, style: v === curP ? "success" : "primary" })),
            [btn("✏️ Custom % (Type Number)", { callback_data: `adm_lb_type_rank_pct|${idx}`, style: "success" })],
            [btn("🔙 Back to Top 5 %", { callback_data: "adm_lb_pcts_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data.startsWith("adm_lb_type_rank_pct|")) {
        const idx = Math.max(0, Math.min(4, parseInt(data.split("|")[1], 10) || 0));
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_edit_rank_pct", rank_idx: idx }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ Enter custom <b>%</b> for <b>Rank #${idx + 1}</b> (e.g. <code>35</code> or <code>12.5</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_lb_set_rank_val|")) {
        const parts = data.split("|");
        const idx = Math.max(0, Math.min(4, parseInt(parts[1], 10) || 0));
        const val = Math.max(0, Math.min(100, parseFloat(parts[2]) || 0));
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const pcts = [...cfg.rank_percents];
        pcts[idx] = val;
        lb.settings.rank_percents = pcts;
        await db.saveLeaderboard(lb);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        const icons = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
        const totalPct = Number(pcts.reduce((s, p) => s + Number(p || 0), 0).toFixed(2));
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ <b>Rank #${idx + 1}</b> updated to <b>${val}%</b>!\n\n${pcts.map((p, i) => `${icons[i]} #${i + 1}: <b>${p}%</b>`).join(" • ")}\n📊 <b>Total:</b> ${totalPct}%`,
          ikb([[btn("🏆 Top 5 Bonus %", { callback_data: "adm_lb_pcts_menu", style: "primary" }), btn("🔙 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_lb_reset_pcts") {
        const lb = await db.getFreshLeaderboard();
        lb.settings.rank_percents = [40, 30, 20, 6, 4];
        await db.saveLeaderboard(lb);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ Top 5 Bonus % reset to default:\n\n1️⃣ #1: <b>40%</b> • 2️⃣ #2: <b>30%</b> • 3️⃣ #3: <b>20%</b> • 4️⃣ #4: <b>6%</b> • 5️⃣ #5: <b>4%</b>`,
          ikb([[btn("🏆 Top 5 Bonus %", { callback_data: "adm_lb_pcts_menu", style: "primary" }), btn("🔙 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_lb_pool_menu") {
        const pCtx = {};
        await checkAndAutoPayoutLeaderboard(db, tg, pCtx).catch(() => {});
        const lb = pCtx.lb || await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const now = nowTs();
        const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
        const todayOtps = Math.max(
          Object.values(lb.daily_stats?.[todayKey] || {}).reduce((s, v) => s + Number(v || 0), 0),
          Object.values(lb.daily_service_payouts?.[todayKey] || {}).reduce((s, d) => s + Number(d?.otps || 0), 0)
        );
        const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
        const autoPct = cfg.auto_pool_percent;
        const todayShare = calcAutoPoolShare(todayPayout, autoPct);
        const qRow = [];
        if (todayShare > 0) qRow.push(btn(`⚡ Use Today ${autoPct}% (৳${todayShare.toFixed(2)})`, { callback_data: "adm_lb_apply_pool|set", style: "success" }));
        const rows = [];
        if (qRow.length) rows.push(qRow);
        rows.push([
          btn("✏️ Custom Amount (৳)", { callback_data: "adm_lb_set_pool", style: "primary" }),
          ...(cfg.bonus_pool > 0 ? [btn("🗑️ Reset to Pending", { callback_data: "adm_lb_remove_pool", style: "danger" })] : []),
        ]);
        rows.push([
          btn("✏️ Pending Text", { callback_data: "adm_lb_set_pending_text", style: "primary" }),
          btn("✏️ Counting Text", { callback_data: "adm_lb_set_counting_text", style: "primary" }),
        ]);
        rows.push([
          btn("📊 Today OTP Breakdown", { callback_data: "adm_lb_today_otp_report", style: "primary" }),
          btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back }),
        ]);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `💰 <b>Bonus Pool &amp; Today OTP Calc</b>\n\n`
          + `• <b>Active Pool:</b> ${cfg.bonus_pool > 0 ? fmtDualCurrency(cfg.bonus_pool, "BDT", walletConfig) : `<i>⏳ ${escapeHtml(cfg.pending_text)} (Live ${formatLiveTime12h(cfg.auto_live_time)} BD)</i>`}\n`
          + `• <b>Today (${todayKey}):</b> ${todayOtps} OTPs • Paid ${fmtDualCurrency(todayPayout, "BDT", walletConfig)} → <b>${autoPct}%:</b> ${fmtDualCurrency(todayShare, "BDT", walletConfig)}\n`
          + `• <b>Pending Text</b> <i>(বোনাসের আগে)</i>: <i>${escapeHtml(cfg.pending_text)}</i>\n`
          + `• <b>Counting Text</b> <i>(বোনাসের পর)</i>: <i>${escapeHtml(cfg.counting_text)}</i>`,
          ikb(rows)
        );
      } else if (data === "adm_lb_auto_menu") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const liveT = formatLiveTime12h(cfg.auto_live_time);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `⚙️ <b>Auto Bonus Pool Schedule</b>\n\n`
          + `• <b>Auto Mode:</b> ${cfg.auto_pool_enabled ? "🟢 ON" : "🔴 OFF"}\n`
          + `• <b>OTP Payout Share:</b> <b>${cfg.auto_pool_percent}%</b>\n`
          + `• <b>Daily Live Time:</b> <b>${liveT} BD</b>\n\n`
          + `<i>প্রতিদিন ${liveT}-এর আগে পেন্ডিং টেক্সট দেখাবে; ${liveT}-এ ১২:০০ AM থেকে জমা হওয়া সব OTP পে-আউটের ${cfg.auto_pool_percent}% লাইভ হবে এবং রাত ১২:০০ AM পর্যন্ত আসা প্রতিটি নতুন OTP-র ${cfg.auto_pool_percent}% এর সাথে যোগ হতে থাকবে।</i>`,
          ikb([
            [btn(cfg.auto_pool_enabled ? "🤖 Auto Live: ON" : "🤖 Auto Live: OFF", { callback_data: "adm_lb_auto_pool_toggle", style: cfg.auto_pool_enabled ? "success" : "danger" })],
            [
              btn(`📈 Pool % (${cfg.auto_pool_percent}%)`, { callback_data: "adm_lb_set_auto_pct", style: "primary" }),
              btn(`⏰ Live Time (${liveT})`, { callback_data: "adm_lb_set_live_time", style: "primary" }),
            ],
            [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data === "adm_lb_today_otp_report") {
        const pCtx = {};
        await checkAndAutoPayoutLeaderboard(db, tg, pCtx).catch(() => {});
        const lb = pCtx.lb || await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const now = nowTs();
        const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
        const autoPct = cfg.auto_pool_percent;
        const todayOtps = Math.max(
          Object.values(lb.daily_stats?.[todayKey] || {}).reduce((s, v) => s + Number(v || 0), 0),
          Object.values(lb.daily_service_payouts?.[todayKey] || {}).reduce((s, d) => s + Number(d?.otps || 0), 0)
        );
        const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
        const todayShare = calcAutoPoolShare(todayPayout, autoPct);
        const svcMap = lb.daily_service_payouts?.[todayKey] || {};
        const svcLines = Object.entries(svcMap).sort((a, b) => (b[1]?.payout || 0) - (a[1]?.payout || 0)).map(([s, d]) => {
          const sp = Number(d?.payout || 0), sc = Number(d?.otps || 0);
          const sShare = Number(((sp * autoPct) / 100).toFixed(4));
          return `  • <b>${escapeHtml(s)}:</b> ${sc} OTPs → ৳${sp.toFixed(2)} (<b>${autoPct}%:</b> ৳${sShare.toFixed(2)})`;
        });
        const rows = [];
        if (todayShare > 0) {
          rows.push([
            btn(`➕ Add +৳${todayShare.toFixed(2)} to Pool`, { callback_data: "adm_lb_apply_pool|add", style: "success" }),
            btn(`⚡ Set Pool = ৳${todayShare.toFixed(2)}`, { callback_data: "adm_lb_apply_pool|set", style: "primary" }),
          ]);
        }
        rows.push([btn(`📈 Change Pool % (${autoPct}%)`, { callback_data: "adm_lb_set_auto_pct", style: "primary" }), btn("🔄 Refresh", { callback_data: "adm_lb_today_otp_report", icon_custom_emoji_id: CUSTOM_EMOJIS.refresh })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `📊 <b>Daily OTP &amp; ${autoPct}% Leaderboard Pool</b>\n\n`
          + `📅 <b>Today (<code>${todayKey}</code>):</b>\n`
          + `• <b>Total OTPs:</b> <b>${todayOtps}</b>\n`
          + `• <b>Total OTP Payout:</b> ${fmtDualCurrency(todayPayout, "BDT", walletConfig)}\n`
          + `• <b>${autoPct}% Bonus Share:</b> ${fmtDualCurrency(todayShare, "BDT", walletConfig)}\n\n`
          + `<b>🏷️ Service Breakdown (Today):</b>\n${svcLines.length ? svcLines.join("\n") : "<i>No OTP payouts recorded today yet.</i>"}\n\n`
          + `🎁 <b>Current Active Today Pool:</b> ${cfg.bonus_pool > 0 ? fmtDualCurrency(cfg.bonus_pool, "BDT", walletConfig) : `<i>⏳ ${escapeHtml(cfg.pending_text)} (Live ${formatLiveTime12h(cfg.auto_live_time)} BD)</i>`}\n`
          + `⏰ <b>Daily Auto Live Time:</b> <b>${formatLiveTime12h(cfg.auto_live_time)} BD</b>\n\n`
          + `<i>Auto Mode ${cfg.auto_pool_enabled ? `ON: ${formatLiveTime12h(cfg.auto_live_time)} BD-র আগে পেন্ডিং মেসেজ দেখাবে ও ঠিক ${formatLiveTime12h(cfg.auto_live_time)}-এ আজকের ${autoPct}% অটো লাইভ হবে` : "OFF (ম্যানুয়াল মোড)"}।</i>`,
          ikb(rows)
        );
      } else if (data === "adm_lb_auto_pool_toggle") {
        const lb = await db.getFreshLeaderboard();
        lb.settings.auto_pool_enabled = lb.settings.auto_pool_enabled === false;
        await db.saveLeaderboard(lb);
        const onNow = lb.settings.auto_pool_enabled !== false;
        const pct = Number(lb.settings.auto_pool_percent ?? 10);
        const liveT = formatLiveTime12h(lb.settings.auto_live_time);
        await tg.safeEditMessage(chatId, msgId, `✅ Daily Auto <b>${pct}%</b> Pool (${liveT} BD) is now <b>${onNow ? "🟢 ON" : "🔴 OFF"}</b>.`, ikb([[btn("⚙️ Auto Settings", { callback_data: "adm_lb_auto_menu", style: "primary" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_lb_set_auto_pct") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const curPct = cfg.auto_pool_percent;
        const liveT = formatLiveTime12h(cfg.auto_live_time);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_auto_pct" }; await db.saveUser(uid, u); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `📈 <b>Set Daily OTP Payout % for Bonus Pool</b>\n\n• <b>Current:</b> <b>${curPct}%</b>\n• <b>Live Time:</b> <b>${liveT} BD</b>\n\nপ্রতিদিন বট যত OTP পাবে ও পে-আউট করবে, তার এই <b>%</b> প্রতিদিন ঠিক <b>${liveT}</b>-এ বোনাস পুলে যোগ হবে (অন্য সময় যোগ হবে না)।\n\nনিচের বাটন থেকে বাছাই করুন অথবা নিজের সংখ্যা লিখে পাঠান (যেমন <code>10</code> বা <code>15</code>)। বাতিল করতে /cancel।`,
          ikb([
            [5, 10, 15].map((v) => btn(v === 10 ? "10% (Default)" : `${v}%`, { callback_data: `adm_lb_quick_auto_pct|${v}`, style: v === curPct ? "success" : "primary" })),
            [20, 25, 30].map((v) => btn(`${v}%`, { callback_data: `adm_lb_quick_auto_pct|${v}`, style: v === curPct ? "success" : "primary" })),
            [btn("✏️ Custom % (Type Number)", { callback_data: "adm_lb_type_auto_pct", style: "success" })],
            [btn("🔙 Back", { callback_data: "adm_lb_auto_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data === "adm_lb_type_auto_pct") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_auto_pct" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ Enter custom <b>Daily Pool %</b> from OTP payouts (e.g. <code>10</code>, <code>12.5</code> or <code>25</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_lb_quick_auto_pct|")) {
        const val = Math.max(0, Math.min(100, parseFloat(data.split("|")[1]) || 0));
        const lb = await db.getFreshLeaderboard();
        lb.settings.auto_pool_percent = Number(val.toFixed(2));
        await db.saveLeaderboard(lb);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        const liveT = formatLiveTime12h(lb.settings.auto_live_time);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ Daily Leaderboard Pool % set to <b>${lb.settings.auto_pool_percent}%</b>!\n\nপ্রতিদিন ঠিক <b>${liveT} BD</b>-এ সব OTP পে-আউটের <b>${lb.settings.auto_pool_percent}%</b> বোনাস হিসেবে যোগ হবে।`,
          ikb([[btn("⚙️ Auto Settings", { callback_data: "adm_lb_auto_menu", style: "primary" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_lb_set_live_time") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const curT = formatLiveTime12h(cfg.auto_live_time);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_live_time" }; await db.saveUser(uid, u); }
        await tg.sendMessage(
          chatId,
          `⏰ <b>Daily Leaderboard Bonus Live Time (BD Time)</b>\n\n• <b>Current Time:</b> <b>${curT} BD</b>\n\nএই সময়ের আগে ইউজাররা বোনাস ব্যালেন্সের বদলে পেন্ডিং মেসেজ (<i>"${escapeHtml(cfg.pending_text)}"</i>) দেখবে, এবং ঠিক <b>${curT}</b>-এ আজকের OTP পে-আউটের <b>${cfg.auto_pool_percent}%</b> স্বয়ংক্রিয়ভাবে লাইভ হয়ে যাবে।\n\nনিচের সময় থেকে বাছাই করুন অথবা যেকোনো সময় লিখে পাঠান (যেমন <code>12 PM</code>, <code>3:30 PM</code>, <code>6 PM</code>, <code>12:00 AM</code>)। বাতিল করতে /cancel।`,
          {
            reply_markup: ikb([
              [btn("🕛 12:00 PM (দুপুর)", { callback_data: "adm_lb_quick_live|12:00", style: cfg.auto_live_time === "12:00" ? "success" : "primary" }), btn("🕑 2:00 PM", { callback_data: "adm_lb_quick_live|14:00", style: cfg.auto_live_time === "14:00" ? "success" : "primary" })],
              [btn("🕓 4:00 PM", { callback_data: "adm_lb_quick_live|16:00", style: cfg.auto_live_time === "16:00" ? "success" : "primary" }), btn("🕔 5:00 PM", { callback_data: "adm_lb_quick_live|17:00", style: cfg.auto_live_time === "17:00" ? "success" : "primary" })],
              [btn("🕕 6:00 PM", { callback_data: "adm_lb_quick_live|18:00", style: cfg.auto_live_time === "18:00" ? "success" : "primary" }), btn("🕖 7:00 PM", { callback_data: "adm_lb_quick_live|19:00", style: cfg.auto_live_time === "19:00" ? "success" : "primary" })],
              [btn("🕗 8:00 PM", { callback_data: "adm_lb_quick_live|20:00", style: cfg.auto_live_time === "20:00" ? "success" : "primary" }), btn("🕘 9:00 PM", { callback_data: "adm_lb_quick_live|21:00", style: cfg.auto_live_time === "21:00" ? "success" : "primary" })],
              [btn("✏️ Custom Time (যেকোনো সময়)", { callback_data: "adm_lb_type_live_time", style: "success" })],
              [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
            ]),
          }
        );
      } else if (data === "adm_lb_type_live_time") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_live_time" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ যেকোনো <b>Daily Live Time (BD Time)</b> লিখে পাঠান (যেমন <code>12 PM</code>, <code>12:30 PM</code>, <code>5 PM</code>, <code>18:00</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_lb_quick_live|")) {
        const norm = parseLiveTime(data.split("|")[1]) || "17:00";
        const { lb, disp, startedNow } = await applyLeaderboardLiveTime(db, walletConfig, norm);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ Daily Auto Live Time set to <b>${disp} BD</b>!\n\n${!startedNow ? `⏳ ইউজাররা এখন পেন্ডিং মেসেজ দেখবে এবং <b>${disp} BD</b>-এ বোনাস অটো লাইভ হবে।` : `🟢 সময় পেরিয়ে যাওয়ায় আজকের বোনাস পুল (${fmtDualCurrency(lb.settings.bonus_pool || 0, "BDT", walletConfig)}) লাইভ হয়েছে।`}`,
          ikb([[btn("🏆 Back to Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data.startsWith("adm_lb_apply_pool|")) {
        const mode = data.split("|")[1];
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const now = nowTs();
        const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
        const basePayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
        const share = Number(((basePayout * cfg.auto_pool_percent) / 100).toFixed(2));
        if (mode === "add") lb.settings.bonus_pool = Number((cfg.bonus_pool + share).toFixed(2));
        else lb.settings.bonus_pool = share;
        lb.settings.pool_set_day = "";
        lb.settings.auto_live_day = lb.settings.bonus_pool > 0 ? todayKey : "";
        lb.settings.pool_source = "auto";
        await db.saveLeaderboard(lb);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          `✅ Active Today Bonus Pool updated to ${fmtDualCurrency(lb.settings.bonus_pool, "BDT", walletConfig)}!`,
          ikb([[btn("📊 Back to Report", { callback_data: "adm_lb_today_otp_report" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]])
        );
      } else if (data === "adm_lb_set_pending_text") {
        const lb = await db.getLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_pending_text" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ <b>Custom Pending Bonus Message</b>\n\nবোনাস সেট করা না থাকলে লিডারবোর্ডে যে লেখাটি দেখাবে তা পাঠান।\n\n• <b>Current:</b> <i>${escapeHtml(cfg.pending_text)}</i>\n• <b>Default:</b> <i>${escapeHtml(DEFAULT_LB_PENDING_TEXT)}</i>\n\nনতুন যেকোনো টেক্সট পাঠান (বা আগের ডিফল্ট ফিরিয়ে আনতে <code>reset</code> লিখুন / নিচের বাটন চাপুন)। বাতিল করতে /cancel।`, {
          reply_markup: ikb([
            [btn("🔄 Reset to Default", { callback_data: "adm_lb_reset_pending_text", style: "danger" })],
            [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ]),
        });
      } else if (data === "adm_lb_reset_pending_text") {
        const lb = await db.getLeaderboard();
        lb.settings.pending_text = "";
        await db.saveLeaderboard(lb);
        const u = await db.getUser(uid); if (u) { u.pending_action = null; await db.saveUser(uid, u); }
        await tg.safeEditMessage(chatId, msgId, `✅ Pending bonus text reset to default:\n\n📊 <i>${escapeHtml(DEFAULT_LB_PENDING_TEXT)}</i>`, ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_lb_set_counting_text") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_counting_text" }; await db.saveUser(uid, u); }
        await tg.sendMessage(
          chatId,
          `✏️ <b>Custom Bonus Counting Text</b>\n\nবোনাস যোগ হওয়ার পর মিনি অ্যাপ ও লিডারবোর্ডে ছোট যে লেখাটি দেখাবে তা এখান থেকে পরিবর্তন করতে পারবেন।\n\n• <b>Current:</b> <i>${escapeHtml(cfg.counting_text)}</i>\n• <b>Default:</b> <i>${escapeHtml(DEFAULT_LB_COUNTING_TEXT)}</i>\n\nনিচের বাটন থেকে বাছাই করুন অথবা নিজের মতো টেক্সট লিখে পাঠান (ডিফল্টে ফিরতে <code>reset</code> লিখুন)। বাতিল করতে /cancel।`,
          {
            reply_markup: ikb([
              [btn("⚡ ওটিপি কাউন্ট হচ্ছে রাত ১২ টা পর্যন্ত", { callback_data: "adm_lb_quick_counting_text", style: "success" })],
              [btn("🔄 Reset Default (বোনাস যোগ হবে রাত ১২ টা পর্যন্ত)", { callback_data: "adm_lb_reset_counting_text", style: "danger" })],
              [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
            ]),
          }
        );
      } else if (data === "adm_lb_quick_counting_text") {
        const lb = await db.getFreshLeaderboard();
        lb.settings.counting_text = "ওটিপি কাউন্ট হচ্ছে রাত ১২ টা পর্যন্ত";
        await db.saveLeaderboard(lb);
        const u = await db.getUser(uid); if (u?.pending_action) { u.pending_action = null; await db.saveUser(uid, u); }
        await tg.safeEditMessage(chatId, msgId, `✅ Bonus counting text updated to:\n\n⏳ <i>${escapeHtml(lb.settings.counting_text)}</i>`, ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_lb_reset_counting_text") {
        const lb = await db.getFreshLeaderboard();
        lb.settings.counting_text = "";
        await db.saveLeaderboard(lb);
        const u = await db.getUser(uid); if (u?.pending_action) { u.pending_action = null; await db.saveUser(uid, u); }
        await tg.safeEditMessage(chatId, msgId, `✅ Bonus counting text reset to default:\n\n⏳ <i>${escapeHtml(DEFAULT_LB_COUNTING_TEXT)}</i>`, ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_lb_set_pool") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const now = nowTs();
        const todayKey = new Date((now + 6 * 3600) * 1000).toISOString().slice(0, 10);
        await syncDailyOtpPayoutsFromEvents(db, lb, walletConfig, [todayKey]);
        const autoPct = cfg.auto_pool_percent;
        const todayPayout = Math.max(0, Number(lb.daily_payouts?.[todayKey] || 0));
        const todayShare = calcAutoPoolShare(todayPayout, autoPct);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_pool" }; await db.saveUser(uid, u); }
        const qBtns = [];
        if (todayShare > 0) qBtns.push(btn(`⚡ Use Today ${autoPct}% (৳${todayShare.toFixed(2)})`, { callback_data: "adm_lb_apply_pool|set", style: "success" }));
        await tg.sendMessage(
          chatId,
          `💰 <b>Set Bonus Pool (BDT)</b>\n\n`
          + `📊 <b>Suggested (${autoPct}% of Today's OTP Payouts):</b>\n`
          + `• Today (<code>${todayKey}</code>): ${fmtDualCurrency(todayShare, "BDT", walletConfig)} <i>(from ৳${todayPayout.toFixed(2)})</i>\n\n`
          + `নিচের বাটনে ট্যাপ করে সরাসরি সেট করতে পারেন, অথবা নিজের ইচ্ছামতো কম-বেশি যেকোনো BDT অ্যামাউন্ট লিখে পাঠান (যেমন <code>500</code>, বা পেন্ডিং রাখতে <code>0</code>):\n\nSend /cancel to abort.`,
          qBtns.length ? { reply_markup: ikb([qBtns]) } : {}
        );
      } else if (data === "adm_lb_remove_pool") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        lb.settings.bonus_pool = 0;
        lb.settings.pool_set_day = "";
        lb.settings.auto_live_day = "";
        await db.saveLeaderboard(lb);
        await tg.safeEditMessage(chatId, msgId, `🗑️ Today's Leaderboard Bonus Pool has been reset to ৳0!\n\n📊 <i>লাইভ সময়ের আগে পেন্ডিং মেসেজ দেখাবে, অথবা পুরোপুরি বন্ধ রাখতে Auto Live OFF করতে পারেন।</i>`, ikb([[btn("🏆 Back to Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_lb_set_pcts") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_pcts" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `📊 Enter <b>5 percentages</b> separated by space for Top 1 to Top 5:\n\nDefault: <code>40 30 20 6 4</code>\n<i>(Top 1=40%, Top 2=30%, Top 3=20%, Top 4=6%, Top 5=4%)</i>\n\nSend /cancel to abort.`);
      } else if (data === "adm_lb_set_reward") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_reward" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `🎁 <b>Set Leaderboard Reward</b>\n\nখুব সহজে ২ভাবেই সেট করতে পারবেন:\n\n<b>১. শুধু ৫ জন বিজয়ীর টাকার পরিমাণ লিখুন (স্পেস দিয়ে):</b>\n<code>500 300 200 100 100</code>\n<i>(বট নিজেই ১ থেকে ৫ নম্বর সাজিয়ে নেবে)</i>\n\n<b>২. অথবা নিজের মতো যেকোনো লেখা পাঠান:</b>\n<code>🥇 ১ম: ৳500\n🥈 ২য়: ৳300\n🥉 ৩য়: ৳200\n🏅 ৪র্থ-৫ম: ৳100</code>\n\nবাতিল করতে /cancel লিখুন।`);
      } else if (data === "adm_lb_min_otp_menu") {
        const lb = await db.getFreshLeaderboard();
        const cfg = getLeaderboardConfig(lb);
        const curMin = Number(cfg.min_otps_for_bonus || 0);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `🎯 <b>Minimum OTP Required for Leaderboard</b>\n\n• <b>Current Limit:</b> <b>${curMin > 0 ? `${curMin} OTPs / day` : "0 (No Minimum)"}</b>\n\nপ্রতিদিন অন্তত এতগুলো OTP না আনলে ইউজার লিডারবোর্ডে উঠবে না এবং বোনাসও পাবে না (Rules &amp; Split-এও এটি দেখাবে)।\n\nনিচের বাটন থেকে যেকোনো সময় পরিবর্তন করুন (যেমন <code>50</code>, <code>100</code>) অথবা <b>✏️ Custom OTPs</b> চাপুন:`,
          ikb([
            [0, 25, 50].map((v) => btn(v === 0 ? "0 (No Limit)" : (v === 50 ? "50 OTP (Default)" : `${v} OTP`), { callback_data: `adm_lb_quick_min_otp|${v}`, style: v === curMin ? "success" : "primary" })),
            [75, 100, 150].map((v) => btn(`${v} OTP`, { callback_data: `adm_lb_quick_min_otp|${v}`, style: v === curMin ? "success" : "primary" })),
            [btn("✏️ Custom OTPs (Type Number)", { callback_data: "adm_lb_type_min_otp", style: "success" })],
            [btn("🔙 Back", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
          ])
        );
      } else if (data === "adm_lb_type_min_otp") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_lb_set_min_otp" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `✏️ লিডারবোর্ডে ওঠা ও বোনাস পাওয়ার জন্য <b>মিনিমাম কতটি OTP</b> লাগবে তা লিখে পাঠান (যেমন <code>50</code>, <code>100</code> বা লিমিট বন্ধ করতে <code>0</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_lb_quick_min_otp|")) {
        const val = Math.max(0, Math.min(100000, parseInt(data.split("|")[1], 10) || 0));
        const lb = await db.getFreshLeaderboard();
        lb.settings.min_otps_for_bonus = val;
        await db.saveLeaderboard(lb);
        const au = await db.getUser(uid); if (au?.pending_action) { au.pending_action = null; await db.saveUser(uid, au); }
        await tg.safeEditMessage(
          chatId,
          msgId,
          val > 0
            ? `✅ Leaderboard minimum OTP updated to <b>${val} OTPs/day</b>!\n\n🎯 এখন থেকে প্রতিদিন কমপক্ষে <b>${val}টি OTP</b> না আনলে লিডারবোর্ডে উঠবে না ও বোনাস পাবে না।`
            : `✅ Leaderboard minimum OTP limit removed (<b>0 / No Minimum</b>).`,
          ikb([[btn("🎯 Min OTP Settings", { callback_data: "adm_lb_min_otp_menu", style: "primary" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]])
        );
      } else if (data === "adm_lb_toggle") {
        const lb = await db.getLeaderboard(); lb.settings.enabled = lb.settings.enabled === false; await db.saveLeaderboard(lb);
        await tg.safeEditMessage(chatId, msgId, `✅ Leaderboard is now <b>${lb.settings.enabled ? "ON" : "OFF"}</b>.`, ikb([[btn("🏆 Back to Settings", { callback_data: "adm_lb_settings_menu" })]]));
      } else if (data === "adm_lb_cycle_toggle") {
        const lb = await db.getLeaderboard();
        const wasWeekly = (lb.settings.cycle_type || "weekly") === "weekly";
        lb.settings.cycle_type = wasWeekly ? "daily" : "weekly";
        lb.settings.cycle_hours = wasWeekly ? 24 : 168;
        await db.saveLeaderboard(lb);
        await tg.safeEditMessage(chatId, msgId, `✅ Leaderboard cycle switched to <b>${wasWeekly ? "Daily (24h)" : "Weekly (7 Days)"}</b>.`, ikb([[btn("🏆 Back to Settings", { callback_data: "adm_lb_settings_menu" })]]));
      }
      else if (data === "adm_menu_wallet") {
        const pendCnt = await db.countWithdrawals("pending_manual");
        const [wTxt, wKb] = adminWalletMenuPayload(walletConfig, "", pendCnt);
        await tg.safeEditMessage(chatId, msgId, wTxt, wKb);
      } else if (data === "adm_toggle_withdraw") {
        walletConfig.withdraw_enabled = !(walletConfig.withdraw_enabled !== false);
        await db.saveWalletConfig(walletConfig);
        const pendCnt = await db.countWithdrawals("pending_manual");
        const [wTxt, wKb] = adminWalletMenuPayload(walletConfig, `🔔 <b>Withdraw System turned ${walletConfig.withdraw_enabled ? "ON 🟢" : "OFF 🔴"}!</b>`, pendCnt);
        await tg.safeEditMessage(chatId, msgId, wTxt, wKb);
      } else if (data === "adm_toggle_dual_currency") {
        walletConfig.dual_currency_enabled = !(walletConfig.dual_currency_enabled !== false);
        if (!walletConfig.dual_currency_enabled) walletConfig.default_currency = "BDT";
        await db.saveWalletConfig(walletConfig);
        const pendCnt = await db.countWithdrawals("pending_manual");
        const [wTxt, wKb] = adminWalletMenuPayload(walletConfig, `🔔 <b>Dual Currency (USD $) turned ${walletConfig.dual_currency_enabled ? "ON ✅" : "OFF ❌ (BDT Only)"}!</b>`, pendCnt);
        await tg.safeEditMessage(chatId, msgId, wTxt, wKb);
      } else if (data === "adm_set_usd_rate") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_usd_rate" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `💱 Enter how many <b>BDT (৳)</b> equal <b>$1 USD</b> (Current: <code>${getUsdRate(walletConfig).toFixed(2)}</code>, e.g. <code>125</code> or <code>128</code>):\n\nSend /cancel to abort.`);
      } else if (data === "adm_toggle_default_currency") {
        if (!isDualCurrencyEnabled(walletConfig)) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ <b>Dual Currency (USD $)</b> বন্ধ (OFF) থাকায় ডিফল্ট কারেন্সি <b>🇧🇩 BDT (৳)</b>-তেই থাকবে।", ikb([[btn("💰 Back to Wallet & Withdraw", { callback_data: "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const prev = String(walletConfig.default_currency || "BDT").toUpperCase() === "USD" ? "USD" : "BDT";
        walletConfig.default_currency = prev === "USD" ? "BDT" : "USD";
        await db.saveWalletConfig(walletConfig);
        const nowCur = walletConfig.default_currency;
        await tg.safeEditMessage(chatId, msgId, `✅ Default currency for new/unset users set to <b>${nowCur === "USD" ? "🇺🇸 USD ($)" : "🇧🇩 BDT (৳)"}</b>.`, ikb([[btn("💰 Back to Wallet & Withdraw", { callback_data: "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_min_withdraw_menu") {
        const methods = walletConfig.withdraw_methods || {};
        const rows = Object.entries(methods).map(([m, d]) => [btn(`${wdMethodIcon(m)} ${m} (Min ৳${Number(d.min_withdraw ?? 10).toFixed(2)})`, { callback_data: `adm_set_min_wd|${m}`, style: "primary" })]);
        rows.push([btn("🌐 Set All Methods (Same Limit)", { callback_data: "adm_set_min_wd|ALL", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_wallet", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "💳 <b>Minimum Withdraw Settings</b>\n\nSelect a method to change its minimum withdrawal amount (in BDT):", ikb(rows));
      } else if (data.startsWith("adm_set_min_wd|")) {
        const method = data.split("|")[1];
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_min_wd", method }; await db.saveUser(uid, u); }
        const label = method === "ALL" ? "ALL Withdraw Methods" : method;
        await tg.sendMessage(chatId, `💳 Enter new minimum withdraw amount (BDT) for <b>${escapeHtml(label)}</b> (e.g. <code>50</code>):\n\nSend /cancel to abort.`);
      }
      else if (data === "adm_menu_broadcast") {
        const snOn = walletConfig.stock_notify_enabled !== false;
        const mUrl = getMainChannelUrl(walletConfig);
        const supUser = getLiveSupportUsername(walletConfig);
        await tg.safeEditMessage(chatId, msgId, `📢 <b>Announcement &amp; Channels</b>\n\n📢 <b>Main Channel (Support):</b> ${mUrl ? `<code>${escapeHtml(mUrl)}</code>` : "<i>Not Set</i>"}\n💬 <b>Live Support Username:</b> ${supUser ? `<code>@${escapeHtml(supUser)}</code>` : "<i>Not Set (In-bot chat)</i>"}\n🔔 <b>Auto Stock Notify on Add Numbers:</b> ${snOn ? "ON ✅" : "OFF ❌"}\n📣 <i>Send Announcement দিয়ে টেক্সট, ছবি, ভিডিও, ডকুমেন্ট বা ফরওয়ার্ড পোস্ট সবই সব ইউজারকে পাঠাতে পারবেন।</i>`, ikb([[btn("📣 Send Announcement", { callback_data: "adm_announcement", style: "success" })], [btn("📢 Main Channel Link", { callback_data: "adm_main_channel_menu", style: "primary" }), btn("👤 Support Username", { callback_data: "adm_support_user_menu", style: "primary" })], [btn("🔒 Required Channels", { callback_data: "adm_channels_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.channel_settings }), btn("💸 Withdraw News Channel", { callback_data: "adm_wd_news_menu", style: "primary" })], [btn(`🔔 Auto Stock Notify: ${snOn ? "ON ✅" : "OFF ❌"}`, { callback_data: "adm_toggle_stock_notify", style: snOn ? "success" : "danger" }), btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_wd_news_menu") {
        const [nTxt, nKb] = buildWithdrawNewsSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, nTxt, nKb);
      } else if (data === "adm_toggle_wd_news") {
        if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
        if (!walletConfig.channel_logs.withdraw) walletConfig.channel_logs.withdraw = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
        const currentlyOn = resolveWithdrawNewsChannel(walletConfig).enabled;
        const turnOff = currentlyOn;
        walletConfig.channel_logs.withdraw.manually_disabled = turnOff;
        walletConfig.channel_logs.withdraw.enabled = !turnOff;
        await db.saveWalletConfig(walletConfig);
        const [nTxt, nKb] = buildWithdrawNewsSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, nTxt, nKb);
      } else if (data === "adm_set_wd_news_url") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_wd_news_url" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "📢 Send your <b>Withdraw News Channel</b> link or <code>@ChannelUsername</code> (e.g. <code>@YourNewsChannel</code> or <code>https://t.me/YourNewsChannel</code>):\n\n<i>(নোট: বটকে ওই চ্যানেলে অবশ্যই Admin করতে হবে, অথবা চ্যানেলের ভেতর সরাসরি <code>/setnewschannel</code> লিখতে পারেন!)</i>\n\nSend /cancel to abort.");
      } else if (data === "adm_set_wd_news_id") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_wd_news_id" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "💬 Send the <b>Withdraw News Channel Chat ID</b> (e.g. <code>-1001234567890</code>) or public <code>@ChannelUsername</code>:\n\n• টিপস: চ্যানেলের ভেতর <code>/id</code> লিখলে Chat ID পাবেন অথবা চ্যানেলে <code>/setnewschannel</code> লিখলেই অটো সেট হবে!\n\nSend /cancel to abort.");
      } else if (data.startsWith("adm_pick_wd_news|")) {
        const idx = parseInt(data.split("|")[1], 10);
        const req = Array.isArray(walletConfig.required_channels) ? walletConfig.required_channels : [];
        if (idx >= 0 && idx < req.length) {
          const entry = parseChannelEntry(req[idx]);
          const target = resolveTelegramTargetFromLink(entry.id, entry.url);
          if (target) {
            if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
            walletConfig.channel_logs.withdraw = { ...(walletConfig.channel_logs.withdraw || {}), chat_id: target, channel_url: entry.url || "", enabled: true, manually_disabled: false };
            await db.saveWalletConfig(walletConfig);
          }
        }
        const [nTxt, nKb] = buildWithdrawNewsSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, nTxt, nKb);
      } else if (data === "adm_clear_wd_news") {
        if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
        walletConfig.channel_logs.withdraw = { enabled: false, chat_id: "", bot_token: "", channel_url: "", manually_disabled: false };
        await db.saveWalletConfig(walletConfig);
        const [nTxt, nKb] = buildWithdrawNewsSettingsView(walletConfig);
        await tg.safeEditMessage(chatId, msgId, nTxt, nKb);
      } else if (data === "adm_wd_news_test") {
        const info = resolveWithdrawNewsChannel(walletConfig);
        if (!info.target) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ News Channel এখনো সেট করা হয়নি! লিংক বা Chat ID সেট করুন।", ikb([[btn("🔙 Back", { callback_data: "adm_wd_news_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const sampleWd = { id: "WTEST101", user_id: uid, method: "Bkash", amount: 150, currency: "BDT", account: "01712345678", status: "pending_manual", ts: nowTs() };
        const res = await syncWithdrawNewsChannelPost(null, tg, sampleWd, { uid, name: "Test User" }, { ...walletConfig, channel_logs: { ...(walletConfig.channel_logs || {}), withdraw: { ...(walletConfig.channel_logs?.withdraw || {}), chat_id: info.target, channel_url: info.url, enabled: true, manually_disabled: false } } }, false);
        const statusTxt = res?.ok
          ? `✅ Test withdraw notification sent successfully to <code>${escapeHtml(info.target)}</code>!`
          : `❌ Failed to send to <code>${escapeHtml(info.target)}</code>: <code>${escapeHtml(res?.description || "Bot must be Admin in that channel with Post Messages permission")}</code>`;
        await tg.safeEditMessage(chatId, msgId, statusTxt, ikb([[btn("📢 Back to News Channel", { callback_data: "adm_wd_news_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_main_channel_menu") {
        const curUrl = getMainChannelUrl(walletConfig);
        const rows = [[btn("✏️ Set Main Channel Link", { callback_data: "adm_set_main_channel", style: "success" })]];
        if (curUrl) rows.push([btn("🗑️ Remove Main Channel Button", { callback_data: "adm_clear_main_channel", style: "danger" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `📢 <b>Support Main Channel Setup</b>\n\n• <b>Current Link:</b> ${curUrl ? `<code>${escapeHtml(curUrl)}</code>` : "<i>Not Set (Hidden in Support menu)</i>"}\n\nইউজারের <b>💬 Support</b> মেনুতে <b>📢 Main Channel</b> বাটন চাপলে এই চ্যানেলের লিংকে নিয়ে যাবে।`, ikb(rows));
      } else if (data === "adm_set_main_channel") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_main_channel" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "📢 Send your <b>Main Channel</b> username or invite link (e.g. <code>@YourChannel</code> or <code>https://t.me/YourChannel</code>):\n\nSend /cancel to abort.");
      } else if (data === "adm_clear_main_channel") {
        walletConfig.main_channel_url = "";
        walletConfig.main_channel_cleared = true;
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, "✅ Main Channel button removed from Support menu.", ikb([[btn("📢 Main Channel Setup", { callback_data: "adm_main_channel_menu", style: "primary" }), btn("🔙 Back", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_support_user_menu") {
        const curUser = getLiveSupportUsername(walletConfig);
        const curLink = getLiveSupportUrl(walletConfig);
        const rows = [[btn("✏️ Set Support Username", { callback_data: "adm_set_support_user", style: "success" })]];
        if (curUser) rows.push([btn("🗑️ Remove Support Username", { callback_data: "adm_clear_support_user", style: "danger" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `👤 <b>Live Support Username Setup</b>\n\n• <b>Current Username:</b> ${curUser ? `<code>@${escapeHtml(curUser)}</code> (${escapeHtml(curLink)})` : "<i>Not Set (Uses In-Bot Live Chat)</i>"}\n\nইউজারের <b>💬 Support</b> মেনুতে <b>💬 Live Support Chat</b> বাটন চাপলে সরাসরি আপনার এই ইউজারনেমে মেসেজ করার জন্য নিয়ে যাবে।`, ikb(rows));
      } else if (data === "adm_set_support_user") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_support_user" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "👤 Send your <b>Live Support</b> Telegram username or link (e.g. <code>@YourUsername</code> or <code>https://t.me/YourUsername</code>):\n\nSend /cancel to abort.");
      } else if (data === "adm_clear_support_user") {
        walletConfig.support_username = "";
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, "✅ Support username removed. <b>💬 Live Support Chat</b> will now use in-bot chat.", ikb([[btn("👤 Support Username Setup", { callback_data: "adm_support_user_menu", style: "primary" }), btn("🔙 Back", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_channels_menu") {
        const chs = (walletConfig.required_channels || []).map((c) => parseChannelEntry(c));
        const chCount = chs.filter((c) => c.kind !== "group").length;
        const grpCount = chs.filter((c) => c.kind === "group").length;
        const mUrl = getMainChannelUrl(walletConfig);
        const otpGrp = walletConfig?.channel_logs?.otp_group || {};
        const otpTarget = resolveOtpGroupPostChatId(walletConfig);
        const otpUrl = String(otpGrp.channel_url || "").trim();
        const otpAlreadyAdded = otpTarget && chs.some((c) => c.id === otpTarget || (otpUrl && c.url === otpUrl));
        const rows = chs.map((e, idx) => [btn(`❌ Remove ${e.kind === "group" ? "👥" : "📢"} ${e.id}`, { callback_data: `adm_del_ch|${idx}`, style: "danger" })]);
        rows.push([
          btn("➕ Add Channel", { callback_data: "adm_add_ch_kind|channel", style: "success" }),
          btn("➕ Add Group", { callback_data: "adm_add_ch_kind|group", style: "success" }),
        ]);
        if (otpTarget && otpUrl && !otpAlreadyAdded) {
          rows.push([btn("👥 Add Connected OTP Group", { callback_data: "adm_add_otp_ch", style: "primary" })]);
        }
        rows.push([btn("📢 Main Channel Link", { callback_data: "adm_main_channel_menu", style: "primary" })]);
        if (chs.length) rows.push([btn("🗑️ Clear All (Disable Force Join)", { callback_data: "adm_clear_channels", style: "danger" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_broadcast", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const listTxt = chs.length
          ? chs.map((e, i) => `${i + 1}. ${e.kind === "group" ? "👥 Group" : "📢 Channel"}: <code>${escapeHtml(e.id)}</code>${e.url ? ` (${escapeHtml(e.url)})` : ""}`).join("\n")
          : "<i>No required channels/groups (Force Join disabled)</i>";
        await tg.safeEditMessage(chatId, msgId, `🔒 <b>Required Join Settings (Force Join)</b>\n\n📊 <b>Setup:</b> <b>${chCount}/2</b> Channels • <b>${grpCount}/1</b> Group\n📢 <b>Main Channel (OTP Group ✈️ Btn):</b> ${mUrl ? `<code>${escapeHtml(mUrl)}</code>` : "<i>Not Set</i>"}\n\n${listTxt}\n\n<i>বট /start করলে ইউজারকে এই চ্যানেল ও গ্রুপগুলোতে আগে জয়েন করতে হবে। (বটকে সবগুলোতে Admin করুন)</i>`, ikb(rows));
      } else if (data === "adm_add_channel" || data.startsWith("adm_add_ch_kind|")) {
        const kind = data.startsWith("adm_add_ch_kind|") ? (data.split("|")[1] === "group" ? "group" : "channel") : "channel";
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_add_channel", kind }; await db.saveUser(uid, u); }
        const kindLbl = kind === "group" ? "Group (গ্রুপ)" : "Channel (চ্যানেল)";
        await tg.sendMessage(chatId, `📢 Send the required <b>${kindLbl}</b> username or link:\n\n• Public: <code>@Your${kind === "group" ? "Group" : "Channel"}</code> or <code>https://t.me/Your${kind === "group" ? "Group" : "Channel"}</code>\n• Private: <code>-1001234567890 | https://t.me/+InviteLink</code>\n\n<i>(নোট: বটটিকে অবশ্যই ওই ${kind === "group" ? "গ্রুপে" : "চ্যানেলে"} <b>Admin</b> করতে হবে, নইলে জয়েন চেক করা যাবে না!)</i>\nSend /cancel to abort.`);
      } else if (data === "adm_add_otp_ch") {
        const otpGrp = walletConfig?.channel_logs?.otp_group || {};
        const otpTarget = resolveOtpGroupPostChatId(walletConfig);
        const otpUrl = String(otpGrp.channel_url || "").trim();
        if (!otpTarget || !otpUrl) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ OTP Group link or Chat ID is not set yet.", ikb([[btn("🔙 Back", { callback_data: "adm_channels_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        if (!Array.isArray(walletConfig.required_channels)) walletConfig.required_channels = [];
        const exists = walletConfig.required_channels.some((c) => { const e = parseChannelEntry(c); return e.id === otpTarget || e.url === otpUrl; });
        if (!exists) {
          walletConfig.required_channels.push({ id: otpTarget, url: otpUrl, kind: "group" });
          walletConfig.channels_updated_at = nowTs();
          await db.saveWalletConfig(walletConfig);
        }
        await tg.safeEditMessage(chatId, msgId, `✅ Connected OTP Group added to Required Join list!\n👥 <code>${escapeHtml(otpTarget)}</code>`, ikb([[btn("🔒 Back to Force Join", { callback_data: "adm_channels_menu", style: "primary" })]]));
      } else if (data.startsWith("adm_del_ch|")) {
        const idx = parseInt(data.split("|")[1], 10);
        if (Array.isArray(walletConfig.required_channels) && idx >= 0 && idx < walletConfig.required_channels.length) {
          walletConfig.required_channels.splice(idx, 1);
          walletConfig.channels_updated_at = nowTs();
          await db.saveWalletConfig(walletConfig);
        }
        await tg.safeEditMessage(chatId, msgId, "✅ Channel removed.", adminPanelKb(uid, env, walletConfig));
      } else if (data === "adm_clear_channels") {
        walletConfig.required_channels = [];
        walletConfig.channels_updated_at = nowTs();
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, "✅ All required channels cleared (Force Join disabled).", adminPanelKb(uid, env, walletConfig));
      }
      else if (data === "adm_menu_otp") {
        const apis = walletConfig.otp_inbox_api?.apis || [];
        const showCheckBtn = walletConfig.show_check_otp_btn !== false;
        const diag = globalThis._lastOtpPollDiag;
        const diagLine = diag ? `\n📡 <b>Last Poll Status:</b> <code>${escapeHtml(diag.msg)}</code>` : "";
        const kb = ikb([
          [btn("➕ Add API (URL & Key)", { callback_data: "adm_otp_api_add", style: "success" }), btn(`📋 Manage APIs (${apis.length})`, { callback_data: "adm_otp_api_list", style: "primary" })],
          [btn("🔄 Poll APIs Now", { callback_data: "adm_otp_api_poll", style: "primary" }), btn("📊 Sent vs Missed Log", { callback_data: "adm_otp_missed", style: "primary" })],
          [btn(showCheckBtn ? "📩 Check OTP Btn: ON" : "📩 Check OTP Btn: OFF", { callback_data: "adm_toggle_check_otp_btn", style: showCheckBtn ? "success" : "danger" }), btn("👥 OTP Group Settings", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.otp_group })],
          [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `📥 <b>OTP System & Inbox</b>\n\n⚡ <b>Direct Webhook URL (&lt;1s Push):</b>\n<code>https://number-bot-10.pages.dev/api/otp</code>\n<i>(Supports GET &amp; POST: number, sms, service, code, secret)</i>\n\n🔄 <b>Auto-Watch Fast Poll:</b> Active (2s poll on Get Number / Activity / /cron)\n🔌 <b>Configured REST APIs:</b> ${apis.length}\n📩 <b>User Check OTP Button:</b> ${showCheckBtn ? "🟢 Visible" : "🔴 Hidden"}${diagLine}`, kb);
      } else if (data === "adm_otp_missed") {
        const view = await buildOtpMissedLogView(db, walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_otp_log_time") {
        const curMins = getOtpLogDayStartMins(walletConfig);
        const curLabel = formatBdMinutesLabel(curMins);
        const presets = [
          [0, "🕛 12:00 AM (BD রাত ১২টা)"], [240, "🕓 4:00 AM BD"],
          [300, "🕔 5:00 AM BD"], [360, "🕕 6:00 AM BD (UTC 00:00)"],
          [600, "🕙 10:00 AM BD"], [1200, "🕗 8:00 PM BD"],
        ];
        const rows = [];
        for (let i = 0; i < presets.length; i += 2) {
          rows.push(presets.slice(i, i + 2).map(([m, lbl]) => btn(m === curMins ? `✅ ${lbl}` : lbl, { callback_data: `adm_otp_log_set|${m}`, style: m === curMins ? "success" : "primary" })));
        }
        rows.push([btn("✏️ Custom Time লিখুন (BD)", { callback_data: "adm_otp_log_custom", style: "primary" })]);
        rows.push([btn("🔙 Back to Log", { callback_data: "adm_otp_missed", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `⏰ <b>Sent vs Missed Log — Day Start Time (BD)</b>\n\nবর্তমান সেটিংস: <b>${escapeHtml(curLabel)}</b>\n\nআপনার SMS প্যানেলের নতুন দিন যেই বাংলাদেশ সময়ে শুরু হয় সেটি বেছে নিন — সেই সময় অনুযায়ী <b>Today Delivered</b> ও <b>Today Missed</b> হিসাব হবে:`, ikb(rows));
      } else if (data.startsWith("adm_otp_log_set|")) {
        const mins = Math.max(0, Math.min(1439, parseInt(data.split("|")[1], 10) || 0));
        walletConfig = await db.getFreshWalletConfig();
        walletConfig.otp_log_day_start_mins = mins;
        await db.saveWalletConfig(walletConfig);
        const view = await buildOtpMissedLogView(db, walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_otp_log_custom") {
        u.pending_action = { action: "adm_otp_log_custom" };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, "⏰ <b>Custom Day Start Time (Bangladesh Time)</b> লিখুন:\n\nযেমন:\n• <code>6:00 AM</code> অথবা <code>6</code> (সকাল ৬টা BD)\n• <code>12:00 AM</code> অথবা <code>0</code> (রাত ১২টা BD)\n• <code>8:00 PM</code> অথবা <code>20:00</code> (রাত ৮টা BD)\n• <code>4:30 AM</code>\n\nবাতিল করতে /cancel দিন।");
      } else if (data === "adm_otp_repoll") {
        await db.d1.prepare("DELETE FROM seen_api_msgs WHERE msg_key NOT LIKE 'otp_lock|%' AND msg_key NOT LIKE 'otp_miss_lock|%' AND msg_key NOT LIKE 'api_cd|%' AND msg_key NOT LIKE 'api_slow|%'").run().catch(() => {});
        if (globalThis._seenApiMem) globalThis._seenApiMem.clear();
        const logs = [];
        const [activeSet, cnt] = await Promise.all([db.getActiveSoldLast4Set(nowTs(), true), pollOtpInboxApis(db, tg, walletConfig, platforms, true, logs, ctx)]);
        await tg.safeEditMessage(chatId, msgId, `♻️ <b>Safe Re-Poll Complete!</b>\n\n• <b>Newly Delivered:</b> <b>${cnt}</b>\n• <b>Active Unexpired Numbers:</b> <b>${activeSet.size}</b>\n<i>(আগে ডেলিভারি হওয়া ও মিসড লগ সুরক্ষিত থাকায় কোনো ডাবল এন্ট্রি হয়নি)</i>\n\n${logs.length ? logs.join("\n") : ""}`, ikb([[btn("📊 Sent vs Missed Log", { callback_data: "adm_otp_missed", style: "primary" }), btn("🔙 Back", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_toggle_check_otp_btn") {
        walletConfig.show_check_otp_btn = walletConfig.show_check_otp_btn === false;
        await db.saveWalletConfig(walletConfig);
        const onNow = walletConfig.show_check_otp_btn !== false;
        await tg.safeEditMessage(chatId, msgId, `✅ User <b>📩 Check OTP</b> button is now <b>${onNow ? "🟢 ON (Visible)" : "🔴 OFF (Hidden)"}</b>.\n\n<i>OTP delivery via Python bot / API remains active!</i>`, ikb([[btn("🔙 Back to OTP System", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_otp_api_list") {
        const apis = walletConfig.otp_inbox_api?.apis || [];
        const rows = apis.map((a) => [
          btn(`${a.enabled ? "🟢" : "🔴"} ${a.name}`, { callback_data: `adm_otp_api_toggle|${a.id}`, style: a.enabled ? "success" : "primary" }),
          btn("🗑️ Delete", { callback_data: `adm_otp_api_del|${a.id}`, style: "danger" }),
        ]);
        rows.push([btn("➕ Add API", { callback_data: "adm_otp_api_add", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        const txt = apis.length ? `📋 <b>Saved OTP APIs (${apis.length})</b>\nTap name to toggle ON/OFF, or Delete:` : "📋 <b>Saved OTP APIs</b>\n\n<i>No APIs added yet. Tap Add API below!</i>";
        await tg.safeEditMessage(chatId, msgId, txt, ikb(rows));
      } else if (data.startsWith("adm_otp_api_toggle|")) {
        const apiId = data.split("|")[1];
        const apis = walletConfig.otp_inbox_api?.apis || [];
        const target = apis.find((a) => a.id === apiId);
        if (target) { target.enabled = !target.enabled; await db.saveWalletConfig(walletConfig); }
        await tg.safeEditMessage(chatId, msgId, target ? `✅ API <b>${escapeHtml(target.name)}</b> is now <b>${target.enabled ? "ON" : "OFF"}</b>.` : "⚠️ API not found.", ikb([[btn("📋 Back to APIs", { callback_data: "adm_otp_api_list" })]]));
      } else if (data.startsWith("adm_otp_api_del|")) {
        const apiId = data.split("|")[1];
        if (walletConfig.otp_inbox_api?.apis) {
          walletConfig.otp_inbox_api.apis = walletConfig.otp_inbox_api.apis.filter((a) => a.id !== apiId);
          await db.saveWalletConfig(walletConfig);
        }
        await tg.safeEditMessage(chatId, msgId, "🗑️ API deleted.", ikb([[btn("📋 Back to APIs", { callback_data: "adm_otp_api_list" })]]));
      }
      else if (data === "adm_otp_group_menu") {
        const grp = walletConfig?.channel_logs?.otp_group || {};
        const curUrl = grp.channel_url || "";
        const targetChat = resolveOtpGroupPostChatId(walletConfig);
        const curSrc = walletConfig.otp_source_chat_id || env.OTP_SOURCE_CHAT_ID || "";
        const mainChUrl = getMainChannelUrl(walletConfig);
        const showGrpBtn = Boolean(curUrl) && walletConfig.show_otp_group_btn !== false;
        const fwdOn = isOtpGroupFeedEnabled(walletConfig);
        const lastSt = globalThis._lastOtpGroupStatus;
        const stLine = lastSt ? `\n• <b>Last Group Post:</b> ${lastSt.ok ? `✅ OK (<code>${escapeHtml(lastSt.target)}</code>)` : `❌ Failed: <code>${escapeHtml(lastSt.err)}</code>`}` : "";
        const kb = ikb([
          [btn(fwdOn ? "📨 Group OTP Feed: ON ✅" : "📨 Group OTP Feed: OFF ❌", { callback_data: "adm_toggle_otp_group_fwd", style: fwdOn ? "success" : "danger" }), btn(showGrpBtn ? "📩 User Btn: ON" : "📩 User Btn: OFF", { callback_data: "adm_toggle_otp_group_btn", style: showGrpBtn ? "success" : "primary" })],
          [btn("🔗 Set Group Link (URL)", { callback_data: "adm_set_otp_group_url", style: "success" }), btn("💬 Set Group Chat ID", { callback_data: "adm_set_otp_group_chat_id", style: "primary" })],
          [btn("📢 Set Main Channel Link", { callback_data: "adm_main_channel_menu", style: "primary" })],
          ...(targetChat ? [[btn("🧪 Send Test Masked OTP", { callback_data: "adm_otp_group_test", style: "primary" })]] : []),
          ...(curUrl ? [[btn("🗑️ Remove Group Link", { callback_data: "adm_del_otp_group_url", style: "danger" })]] : []),
          [btn("🆔 Set OTP Source Chat ID", { callback_data: "adm_set_otp_source_id" })],
          [btn("🔙 Back", { callback_data: "adm_menu_otp", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
        ]);
        await tg.safeEditMessage(chatId, msgId, `📩 <b>OTP Group Settings</b>\n\n• <b>Live Masked Feed to Group:</b> ${fwdOn ? "🟢 ON (All Users' OTPs forwarded)" : "🔴 OFF (Set Group ID or @link)"}\n• <b>Target Group Chat ID:</b> ${targetChat ? `<code>${escapeHtml(targetChat)}</code>` : "<i>Not Set</i>"}\n• <b>Group Join Link (Button):</b> ${curUrl ? `<code>${escapeHtml(curUrl)}</code>` : "<i>Not Set</i>"}\n• <b>Main Channel ('✈️ Channel' Btn in Group):</b> ${mainChUrl ? `<code>${escapeHtml(mainChUrl)}</code>` : "<i>Not Set</i>"}\n• <b>User '📩 OTP Group' Button:</b> ${showGrpBtn ? "🟢 Visible" : "🔴 Hidden"}\n• <b>OTP Source Chat ID:</b> ${curSrc ? `<code>${escapeHtml(curSrc)}</code>` : "<i>Not Set</i>"}${stLine}\n\n💡 <i>টিপস: আপনার গ্রুপে বটকে Admin বানিয়ে গ্রুপে <code>/setotpgroup</code> লিখলেই অটো কানেক্ট হয়ে যাবে, অথবা নিচের <b>🧪 Send Test Masked OTP</b> চাপুন।</i>`, kb);
      } else if (data === "adm_toggle_otp_group_fwd") {
        if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
        if (!walletConfig.channel_logs.otp_group) walletConfig.channel_logs.otp_group = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
        const turnOff = walletConfig.channel_logs.otp_group.manually_disabled !== true;
        walletConfig.channel_logs.otp_group.manually_disabled = turnOff;
        walletConfig.channel_logs.otp_group.enabled = !turnOff;
        await db.saveWalletConfig(walletConfig);
        const onNow = !turnOff;
        await tg.safeEditMessage(chatId, msgId, `✅ Live Masked OTP forwarding to group is now <b>${onNow ? "🟢 ON" : "🔴 OFF"}</b>.`, ikb([[btn("🔙 Back to OTP Group Settings", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_set_otp_group_chat_id") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_otp_group_chat_id" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "💬 Send the <b>Target OTP Group Chat ID</b> or public <code>@GroupUsername</code> where all users' masked OTPs should be posted:\n\n• টিপস: আপনার গ্রুপে গিয়ে <code>/id</code> লিখলে Chat ID (যেমন <code>-1001234567890</code>) পাবেন\n• বটটিকে অবশ্যই ওই গ্রুপের <b>Admin</b> করতে হবে!\n\nSend /cancel to abort.");
      } else if (data === "adm_otp_group_test") {
        const targetChat = resolveOtpGroupPostChatId(walletConfig);
        if (!targetChat) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Group Chat ID or public @group link not set yet!", ikb([[btn("🔙 Back", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        const grp = walletConfig?.channel_logs?.otp_group || {};
        const grpTg = grp.bot_token ? new TelegramAPI(grp.bot_token) : tg;
        const botUrl = await getBotUrl(tg);
        const channelUrl = getMainChannelUrl(walletConfig);
        const sampleSms = "<#> 523430 is your Facebook code\nH29Q+Fsn4Sr";
        const sampleNum = "393401234689";
        const sampleRate = getRewardRate(walletConfig, "Facebook", "39#High");
        const sampleMsg = formatOtpGroupFeedMessage(platforms, "39#High", "Facebook", sampleNum, "523430", sampleSms, sampleRate, getUserCurrency(null, walletConfig), walletConfig);
        const sampleKb = buildOtpGroupFeedKeyboard("523430", botUrl, channelUrl, sampleSms, sampleNum);
        const res = await grpTg.sendMessage(targetChat, sampleMsg, { disable_web_page_preview: true, ...(sampleKb ? { reply_markup: sampleKb } : {}) });
        const statusTxt = res?.ok
          ? `✅ Test OTP card sent successfully to <code>${escapeHtml(targetChat)}</code>!`
          : `❌ Failed to send to <code>${escapeHtml(targetChat)}</code>: <code>${escapeHtml(res?.description || "Bot must be Admin in that group")}</code>`;
        await tg.safeEditMessage(chatId, msgId, statusTxt, ikb([[btn("🔙 Back to OTP Group Settings", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_del_otp_group_url") {
        if (walletConfig?.channel_logs?.otp_group) walletConfig.channel_logs.otp_group.channel_url = "";
        walletConfig.show_otp_group_btn = false;
        await db.saveWalletConfig(walletConfig);
        await tg.safeEditMessage(chatId, msgId, "🗑️ OTP Group Link removed and button hidden.", ikb([[btn("🔙 Back to OTP Group Settings", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_toggle_otp_group_btn") {
        walletConfig.show_otp_group_btn = walletConfig.show_otp_group_btn === false;
        await db.saveWalletConfig(walletConfig);
        const onNow = walletConfig.show_otp_group_btn !== false;
        await tg.safeEditMessage(chatId, msgId, `✅ User <b>📩 OTP Group</b> button is now <b>${onNow ? "🟢 ON (Visible)" : "🔴 OFF (Hidden)"}</b>.`, ikb([[btn("🔙 Back to OTP Group Settings", { callback_data: "adm_otp_group_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_set_otp_group_url") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_otp_group_url" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "🔗 Send your <b>OTP Group</b> username or invite link (e.g. <code>@YourOtpGroup</code> or <code>https://t.me/+...</code>):\nSend /cancel to abort.");
      } else if (data === "adm_set_otp_source_id") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_otp_source_id" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "🆔 Send the <b>OTP Source Group/Channel Chat ID</b> (e.g. <code>-1003888145264</code>):\nSend /cancel to abort.");
      }
      else if (data === "adm_menu_system") await tg.safeEditMessage(chatId, msgId, "⚙️ <b>System & Security</b>\n\nExport or import full bot data (Users, Balances, Wallets, Settings, Withdrawals & OTP History):", ikb([
        [btn("📦 Export Full Backup (.json)", { callback_data: "adm_backup_export", style: "primary" })],
        [btn("📥 Import Backup (.json)", { callback_data: "adm_backup_import", style: "success" })],
        [btn("🗑️ Cleanup Now", { callback_data: "adm_cleanup_now", style: "danger" })],
        [btn("🔙 Back", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })],
      ]));
      else if (data === "adm_add") {
        const rows = Object.keys(platforms).map((p) => {
          const [bText, bOpts] = serviceBtnProps(p, platforms, { callback_data: `adm_add_svc|${p}` });
          return [btn(bText, bOpts)];
        });
        rows.push([btn("➕ Add / Remove Service", { callback_data: "adm_platforms_menu", style: "success" })]);
        rows.push([btn("🔙 Back", { callback_data: "adm_menu_numbers", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "➕ <b>Select Service:</b>", ikb(rows));
      } else if (data.startsWith("adm_add_svc|")) {
        const svc = data.split("|")[1];
        walletConfig = await db.getFreshWalletConfig();
        const view = buildAddCountryFirstScreen(svc, "", walletConfig, false);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.add_num_ctx = { mode: "add", svc, prov: "", codes: view.codes, removeMode: false, worldPage: 0, searchQuery: "", typedItems: null };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_prov|")) {
        const [, svc, prov] = data.split("|");
        walletConfig = await db.getFreshWalletConfig();
        const view = buildAddCountryFirstScreen(svc, prov || "", walletConfig, false);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.add_num_ctx = { mode: "add", svc, prov: prov || "", codes: view.codes, removeMode: false, worldPage: 0, searchQuery: "", typedItems: null };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_add_back_first") {
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!ac.svc) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        if (u.pending_action?.action === "adm_world_search" || u.pending_action?.action === "adm_add_cty_type") u.pending_action = null;
        const view = buildAddCountryFirstScreen(ac.svc, ac.prov || "", walletConfig, false);
        u.add_num_ctx = { mode: "add", svc: ac.svc, prov: ac.prov || "", codes: view.codes, removeMode: false, worldPage: 0, searchQuery: "", typedItems: null };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_add_remove_mode") {
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!ac.svc) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const nextRm = !ac.removeMode;
        const view = buildAddCountryFirstScreen(ac.svc, ac.prov || "", walletConfig, nextRm);
        u.add_num_ctx = { ...ac, mode: "add", codes: view.codes, removeMode: nextRm };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_unpin|")) {
        const arg = data.slice("adm_add_unpin|".length);
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const selectedSet = new Set((walletConfig.selected_add_countries || []).map(String));
        const ccode = selectedSet.has(arg) ? arg : (/^\d+$/.test(arg) ? String(ac.codes?.[parseInt(arg, 10)] || "").trim() : arg);
        if (!ac.svc || !ccode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        walletConfig.selected_add_countries = (walletConfig.selected_add_countries || []).map(String).filter((c) => c !== ccode);
        await db.saveWalletConfig(walletConfig);
        const view = buildAddCountryFirstScreen(ac.svc, ac.prov || "", walletConfig, Boolean(ac.removeMode));
        u.add_num_ctx = { ...ac, mode: "add", codes: view.codes, removeMode: view.codes.length ? Boolean(ac.removeMode) : false };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_world|")) {
        const reqPage = parseInt(data.split("|")[1], 10) || 0;
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!ac.svc) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const catalog = getWorldCountriesCatalog(walletConfig);
        const view = buildWorldCountriesPickerView("add", ac.svc, ac.prov || "", catalog, reqPage, walletConfig);
        u.add_num_ctx = { mode: "add", svc: ac.svc, prov: ac.prov || "", codes: view.codes, worldPage: view.curPage, searchQuery: "", typedItems: null };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_world_search") {
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (ac.mode !== "manage" && !ac.svc) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please try again.", ikb([[btn("👑 Admin Panel", { callback_data: "adm_panel" })]])); return new Response("OK"); }
        u.pending_action = { action: "adm_world_search", mode: ac.mode === "manage" ? "manage" : "add", service: ac.svc || "", provider: ac.prov || "" };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `🔍 <b>Search World Countries</b>\n\nযে দেশটি খুঁজে উপরে যোগ করতে চান তার নাম বা কোড লিখুন (যেমন <code>Italy</code>, <code>France</code>, <code>880</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_world_pick|")) {
        const idx = parseInt(data.split("|")[1], 10);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const mode = ac.mode === "manage" ? "manage" : "add";
        const ccode = String(ac.codes?.[idx] || "").trim();
        if (!ccode || (mode === "add" && !ac.svc)) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please try again.", ikb([[btn("👑 Admin Panel", { callback_data: "adm_panel" })]])); return new Response("OK"); }
        if (!Array.isArray(walletConfig.selected_add_countries)) walletConfig.selected_add_countries = [];
        const curList = walletConfig.selected_add_countries.map(String);
        const pos = curList.indexOf(ccode);
        const entry = getCountryEntryLabel(ccode, walletConfig);
        let note = "";
        if (pos >= 0) {
          curList.splice(pos, 1);
          note = `🗑️ <b>${escapeHtml(entry.display)}</b> প্রথম স্ক্রিন থেকে সরানো হয়েছে।`;
        } else {
          curList.push(ccode);
          note = `✅ <b>${escapeHtml(entry.display)}</b> প্রথম স্ক্রিনে যোগ করা হয়েছে!`;
        }
        walletConfig.selected_add_countries = curList;
        await db.saveWalletConfig(walletConfig);
        const allWorld = getWorldCountriesCatalog(walletConfig);
        const catalog = ac.searchQuery ? searchAddCountries(allWorld, ac.searchQuery) : allWorld;
        const reqPage = ac.searchQuery ? 0 : Number(ac.worldPage || 0);
        const view = buildWorldCountriesPickerView(mode, ac.svc || "", ac.prov || "", catalog, reqPage, walletConfig, note, ac.searchQuery || "");
        u.add_num_ctx = { ...ac, mode, codes: view.codes, worldPage: view.curPage };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_pin_typed|")) {
        const idx = parseInt(data.split("|")[1], 10);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const ccode = String(ac.codes?.[idx] || "").trim();
        const item = Array.isArray(ac.typedItems) ? ac.typedItems[idx] : null;
        if (!ac.svc || !ccode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        if (item?.isCustom) upsertCustomCountryConfig(walletConfig, ccode, item.customName || ccode, item.iconId || "");
        if (!Array.isArray(walletConfig.selected_add_countries)) walletConfig.selected_add_countries = [];
        const curList = walletConfig.selected_add_countries.map(String);
        const pos = curList.indexOf(ccode);
        if (pos >= 0) curList.splice(pos, 1);
        else curList.push(ccode);
        walletConfig.selected_add_countries = curList;
        await db.saveWalletConfig(walletConfig);
        const items = (ac.typedItems || []).map((t) => ({ ...t, ...getCountryEntryLabel(t.code, walletConfig) }));
        const view = buildTypedCountryResultView(ac.svc, ac.searchQuery || ccode, items, walletConfig);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_code|")) {
        const ccode = data.slice("adm_add_code|".length);
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!ac.svc || !ccode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const baseCode = normalizeExtraBaseCode(ccode);
        const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, false);
        u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: false };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_add_c|")) {
        const key = data.split("|")[1];
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!ac.svc) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        if (key === "TYPE") {
          u.pending_action = { action: "adm_add_cty_type", service: ac.svc, provider: ac.prov || "" };
          await db.saveUser(uid, u);
          await tg.sendMessage(chatId, `✏️ <b>Type Country Name or Code</b> for <b>${escapeHtml(ac.svc)}</b>:\n\n• <code>Italy</code> বা <code>🇮🇹 Italy</code>\n• <code>Bangladesh</code> বা <code>880</code>\n• <code>Italy VIP</code>\n• <code>39 | 🇮🇹 Italy</code>\n\nSend /cancel to abort.`);
        } else if (key === "AUTO") {
          u.pending_action = { action: "add_numbers_upload", service: ac.svc, provider: ac.prov || "", country: "AUTO" };
          await db.saveUser(uid, u);
          await sendAddNumbersUploadPrompt(tg, chatId, walletConfig, ac.svc, "AUTO", ac.prov || "", false);
        } else {
          const idx = parseInt(key, 10);
          const item = Array.isArray(ac.typedItems) && !isNaN(idx) ? ac.typedItems[idx] : null;
          const ccode = ac.codes?.[idx] || "";
          if (!ccode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired. Please select service again.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
          if (item?.isCustom) {
            upsertCustomCountryConfig(walletConfig, ccode, item.customName || ccode, item.iconId || "");
            await db.saveWalletConfig(walletConfig);
          }
          const baseCode = normalizeExtraBaseCode(ccode);
          const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, false);
          u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: false };
          await db.saveUser(uid, u);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        }
      } else if (data === "adm_extra_back" || data.startsWith("adm_extra_back|")) {
        const expCode = data.includes("|") ? normalizeExtraBaseCode(data.slice("adm_extra_back|".length)) : "";
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const baseCode = expCode || normalizeExtraBaseCode(ac.countryBase);
        if (!ac.svc || !baseCode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        if (u.pending_action?.action === "add_numbers_upload" || u.pending_action?.action === "adm_extra_add") u.pending_action = null;
        const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, false);
        u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: false };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_extra_rm_mode" || data.startsWith("adm_extra_rm_mode|")) {
        const expCode = data.includes("|") ? normalizeExtraBaseCode(data.slice("adm_extra_rm_mode|".length)) : "";
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const baseCode = expCode || normalizeExtraBaseCode(ac.countryBase);
        if (!ac.svc || !baseCode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const nextRm = !ac.extraRemoveMode;
        const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, nextRm);
        u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: view.extras.length ? nextRm : false };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_extra_clear|")) {
        const baseCode = normalizeExtraBaseCode(data.slice("adm_extra_clear|".length));
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        if (!baseCode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        clearCountryExtrasConfig(walletConfig, baseCode);
        await db.saveWalletConfig(walletConfig);
        if (ac.mode === "manage_extras" || !ac.svc) {
          const view = buildManageCountryExtrasView(baseCode, walletConfig);
          u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras };
          await db.saveUser(uid, u);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, false);
          u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: false };
          await db.saveUser(uid, u);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        }
      } else if (data.startsWith("adm_extra_del|")) {
        const parts = data.split("|");
        const hasCode = parts.length >= 3;
        const expCode = hasCode ? normalizeExtraBaseCode(parts[1]) : "";
        const idx = parseInt(hasCode ? parts[2] : parts[1], 10);
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const baseCode = expCode || normalizeExtraBaseCode(ac.countryBase);
        const freshExtras = baseCode ? getCountryExtrasList(walletConfig, baseCode) : [];
        const exName = freshExtras[idx] || ac.extraList?.[idx];
        if (!ac.svc || !baseCode || !exName) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        removeCountryExtraConfig(walletConfig, baseCode, exName);
        await db.saveWalletConfig(walletConfig);
        const view = buildCountryExtraPickerView(ac.svc, ac.prov || "", baseCode, walletConfig, Boolean(ac.extraRemoveMode));
        u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: view.extras, extraRemoveMode: view.extras.length ? Boolean(ac.extraRemoveMode) : false };
        await db.saveUser(uid, u);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_extra_add" || data.startsWith("adm_extra_add|")) {
        const expCode = data.includes("|") ? normalizeExtraBaseCode(data.slice("adm_extra_add|".length)) : "";
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const baseCode = expCode || normalizeExtraBaseCode(ac.countryBase);
        if (!ac.svc || !baseCode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const entry = getCountryEntryLabel(baseCode, walletConfig);
        u.pending_action = { action: "adm_extra_add", mode: "add_numbers", service: ac.svc, provider: ac.prov || "", countryBase: baseCode };
        u.add_num_ctx = { ...ac, countryBase: baseCode };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `🏷️ শুধু <b>${escapeHtml(entry.display)}</b>-এর জন্য নতুন Extra নাম লিখুন (যেমন <code>High</code>, <code>Win</code> বা কমা দিয়ে <code>Win, Paste</code>):\n\n<i>এটি শুধুমাত্র ${escapeHtml(entry.label)}-এর জন্য সেভ হবে — অন্য কোনো দেশে দেখাবে না।</i>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_extra_pick|")) {
        const parts = data.split("|");
        const hasCode = parts.length >= 3;
        const expCode = hasCode ? normalizeExtraBaseCode(parts[1]) : "";
        const pickKey = hasCode ? parts[2] : parts[1];
        walletConfig = await db.getFreshWalletConfig();
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const ac = u.add_num_ctx || {};
        const baseCode = expCode || normalizeExtraBaseCode(ac.countryBase);
        if (!ac.svc || !baseCode) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("➕ Add Numbers", { callback_data: "adm_add", style: "success" })]])); return new Response("OK"); }
        const freshExtras = getCountryExtrasList(walletConfig, baseCode);
        const chosenExtra = pickKey === "NONE" ? "" : String(freshExtras[parseInt(pickKey, 10)] || "").trim();
        const finalCountry = chosenExtra ? makeCountryProviderKey(baseCode, chosenExtra) : baseCode;
        const finalProv = chosenExtra ? "" : (ac.prov || "");
        u.pending_action = { action: "add_numbers_upload", service: ac.svc, provider: finalProv, country: finalCountry };
        u.add_num_ctx = { ...ac, countryBase: baseCode, extraList: freshExtras };
        await db.saveUser(uid, u);
        await sendAddNumbersUploadPrompt(tg, chatId, walletConfig, ac.svc, finalCountry, finalProv, true);
      } else if (data.startsWith("adm_cr|")) {
        const [, svc, ccode] = data.split("|");
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const returnToUpload = u.pending_action?.action === "add_numbers_upload";
        const prov = u.pending_action?.provider || "";
        const info = getCountryRateInfo(walletConfig, svc, ccode);
        u.pending_action = { action: "adm_set_cty_rate", service: svc, country: ccode, provider: prov, returnToUpload };
        await db.saveUser(uid, u);
        const cLabel = getCountryButtonLabel(makeCountryProviderKey(ccode, prov));
        await tg.sendMessage(
          chatId,
          `💰 <b>Set Country Reward Rate</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Country:</b> ${escapeHtml(cLabel)}\n• <b>Current Rate:</b> <code>৳${info.rate.toFixed(2)} BDT</code> ${info.isCustom ? "(Custom)" : "(Service Default)"}\n\nনতুন রেট (৳ BDT) লিখে পাঠান (যেমন <code>1.20</code> বা <code>0.80</code>), অথবা সার্ভিসের ডিফল্ট রেটে ফিরে যেতে <code>reset</code> লিখুন:\n\nSend /cancel to abort.`
        );
      } else if (data.startsWith("adm_add_cty_type|")) {
        const [, svc, prov] = data.split("|"), u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_add_cty_type", service: svc, provider: prov || "" }; await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `✏️ Type a <b>Country Name</b> or <b>Code</b> for <b>${escapeHtml(svc)}</b>:\n\n• <code>🇮🇹 Italy</code>\n• <code>Italy VIP</code>\n• <code>324 | 🇮🇹 Italy</code>\n• <code>880</code>\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_add_cty|")) {
        const [, svc, prov, ccode] = data.split("|"), u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "add_numbers_upload", service: svc, provider: prov || "", country: ccode || "AUTO" }; await db.saveUser(uid, u);
        await sendAddNumbersUploadPrompt(tg, chatId, walletConfig, svc, ccode || "AUTO", prov || "", false);
      } else if (data === "adm_remove") {
        const view = await buildRemoveNumbersHomeView(db, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_svc|")) {
        const [, svc, mStr = "0", pStr = "0"] = data.split("|");
        const view = await buildRemoveServiceCountriesView(db, svc, platforms, parseInt(mStr, 10) || 0, parseInt(pStr, 10) || 0);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_sall|")) {
        const svc = data.slice("adm_rem_sall|".length);
        const cmap = await db.getCountryCounts(svc);
        const tot = Object.values(cmap || {}).reduce((a, b) => a + Number(b || 0), 0);
        const rows = [
          [btn(`✅ হ্যাঁ, ${svc}-এর সব (${tot}) ডিলিট করুন`, { callback_data: `adm_rem_sall_ok|${svc}`, style: "danger" })],
          [btn("❌ বাতিল", { callback_data: `adm_rem_svc|${svc}|0|0`, style: "primary" })],
        ];
        await tg.safeEditMessage(chatId, msgId, `⚠️ <b>Confirm Delete ALL Countries</b>\n\nসার্ভিস: <b>${escapeHtml(svc)}</b>\nমোট নাম্বার: <b>${tot}</b>টি\n\nআপনি কি একসাথে <b>${escapeHtml(svc)}</b>-এর সকল দেশের সবগুলো নাম্বার ডিলিট করতে চান?`, ikb(rows));
      } else if (data.startsWith("adm_rem_sall_ok|")) {
        const svc = data.slice("adm_rem_sall_ok|".length);
        const rem = await db.removeNumbersByService(svc, ctx);
        const view = await buildRemoveNumbersHomeView(db, platforms, `✅ <b>${escapeHtml(svc)}</b>-এর সকল দেশের মোট <b>${rem}</b>টি নাম্বার ডিলিট করা হয়েছে!`);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_gdel|")) {
        const [, svc, gStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        if (!grp || !grp.items.length) {
          const view = await buildRemoveServiceCountriesView(db, svc, platforms, 0, curPage, "⚠️ Country already empty.");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          await tg.safeEditMessage(
            chatId,
            msgId,
            `⚠️ <b>Confirm Delete Country</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Country:</b> ${escapeHtml(grp.label)}\n• <b>Total Numbers:</b> <b>${grp.total}</b> (${grp.items.length} Extras)\n\nআপনি কি এই দেশের সবগুলো নাম্বার ডিলিট করতে চান?`,
            ikb([
              [btn(`✅ হ্যাঁ, ${grp.total}টি নাম্বার ডিলিট করুন`, { callback_data: `adm_rem_gdel_ok|${svc}|${gIdx}|${curPage}`, style: "danger" })],
              [btn("❌ বাতিল", { callback_data: `adm_rem_svc|${svc}|0|${curPage}`, style: "primary" })],
            ])
          );
        }
      } else if (data.startsWith("adm_rem_gdel_ok|")) {
        const [, svc, gStr, pStr = "0"] = data.split("|");
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[parseInt(gStr, 10)];
        let note = "⚠️ Country already empty.";
        if (grp && grp.items.length) {
          const rem = await db.removeNumbersByCountries(svc, grp.items.map(([k]) => k), ctx);
          note = `✅ Deleted <b>${rem}</b> numbers (all Extras) from <b>${escapeHtml(grp.label)}</b>!`;
        }
        const view = await buildRemoveServiceCountriesView(db, svc, platforms, 0, parseInt(pStr, 10) || 0, note);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_gall|")) {
        const [, svc, gStr] = data.split("|");
        const gIdx = parseInt(gStr, 10);
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        if (!grp || !grp.items.length) {
          const view = await buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, "⚠️ Country already empty.");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          await tg.safeEditMessage(
            chatId,
            msgId,
            `⚠️ <b>Confirm Delete ALL Extras</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Country:</b> ${escapeHtml(grp.label)}\n• <b>Extras:</b> ${grp.items.length} • <b>Numbers:</b> <b>${grp.total}</b>\n\nআপনি কি <b>${escapeHtml(grp.label)}</b>-এর সব Extra ও সব নাম্বার ডিলিট করতে চান?`,
            ikb([
              [btn(`✅ হ্যাঁ, সব (${grp.total}টি) ডিলিট করুন`, { callback_data: `adm_rem_gall_ok|${svc}|${gIdx}`, style: "danger" })],
              [btn("❌ বাতিল", { callback_data: `adm_rem_grp|${svc}|${gIdx}|0|0`, style: "primary" })],
            ])
          );
        }
      } else if (data.startsWith("adm_rem_gall_ok|")) {
        const [, svc, gStr] = data.split("|");
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[parseInt(gStr, 10)];
        let note = "⚠️ Country already empty.";
        if (grp && grp.items.length) {
          const rem = await db.removeNumbersByCountries(svc, grp.items.map(([k]) => k), ctx);
          note = `✅ Deleted <b>${rem}</b> numbers (all Extras) from <b>${escapeHtml(grp.label)}</b>!`;
        }
        const view = await buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, note);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_grp|")) {
        const [, svc, gStr, mStr = "0", pStr = "0"] = data.split("|");
        const view = await buildRemoveCountryExtrasView(db, svc, parseInt(gStr, 10), platforms, parseInt(mStr, 10) || 0, parseInt(pStr, 10) || 0);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_e0|")) {
        const [, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        const cnt = Number(grp?.items?.[eIdx]?.[1] || 0);
        if (!cKey || cnt <= 0) {
          const view = await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 0, curPage, "⚠️ Extra already empty.");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const exLabel = getCountryButtonLabel(cKey);
          await tg.safeEditMessage(
            chatId,
            msgId,
            `⚠️ <b>Confirm Delete Extra</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Extra:</b> ${escapeHtml(exLabel)}\n• <b>Numbers:</b> <b>${cnt}</b>টি\n\nআপনি কি এই Extra-র সবগুলো নাম্বার ডিলিট করতে চান?`,
            ikb([
              [btn(`✅ হ্যাঁ, ${cnt}টি ডিলিট করুন`, { callback_data: `adm_rem_e0_ok|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "danger" })],
              [btn("❌ বাতিল", { callback_data: `adm_rem_grp|${svc}|${gIdx}|0|${curPage}`, style: "primary" })],
            ])
          );
        }
      } else if (data.startsWith("adm_rem_e0_ok|")) {
        const [, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10);
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        let note = "⚠️ Extra already empty.";
        if (cKey) {
          const rem = await db.removeNumbersByCountry(svc, cKey, ctx);
          note = `✅ Deleted <b>${rem}</b> numbers from <b>${escapeHtml(getCountryButtonLabel(cKey))}</b>!`;
        }
        const nextGroups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const nextGIdx = grp ? nextGroups.findIndex((x) => x.gid === grp.gid) : -1;
        const view = nextGIdx >= 0
          ? await buildRemoveCountryExtrasView(db, svc, nextGIdx, platforms, 0, parseInt(pStr, 10) || 0, note)
          : await buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, note);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rem_e1|")) {
        const [, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10);
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        if (!cKey) {
          const view = await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 1, 0, "ℹ️ Extra is already empty.");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const view = await buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, parseInt(pStr, 10) || 0);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        }
      } else if (data.startsWith("adm_rem_id|")) {
        const [, idStr, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        const row = await db.d1.prepare("SELECT number FROM numbers WHERE id = ?").bind(Number(idStr)).first().catch(() => null);
        if (!row) {
          const view = cKey
            ? await buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, curPage, "⚠️ Number already deleted.")
            : await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 1, 0, "⚠️ Number already deleted.");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          await tg.safeEditMessage(
            chatId,
            msgId,
            `⚠️ <b>Confirm Delete Number</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}${cKey ? `\n• <b>Extra:</b> ${escapeHtml(getCountryButtonLabel(cKey))}` : ""}\n• <b>Number:</b> <code>${escapeHtml(row.number)}</code>\n\nআপনি কি এই নাম্বারটি ডিলিট করতে চান?`,
            ikb([
              [btn(`✅ হ্যাঁ, ডিলিট করুন`, { callback_data: `adm_rem_id_ok|${idStr}|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "danger" })],
              [btn("❌ বাতিল", { callback_data: `adm_rem_e1|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "primary" })],
            ])
          );
        }
      } else if (data.startsWith("adm_rem_id_ok|")) {
        const [, idStr, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        const del = await db.removeNumberById(idStr, svc, cKey || null, ctx);
        if (!cKey) {
          const view = await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 1, 0, del ? "✅ Number deleted!" : "");
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const view = await buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, curPage, del ? "✅ 1 number deleted!" : "⚠️ Already deleted.");
          if (view.total <= 0) {
            const nextGroups = getServiceCountryGroups(await db.getCountryCounts(svc));
            const nextGIdx = grp ? nextGroups.findIndex((x) => x.gid === grp.gid) : -1;
            const backView = nextGIdx >= 0
              ? await buildRemoveCountryExtrasView(db, svc, nextGIdx, platforms, 1, 0, `✅ All numbers in <b>${escapeHtml(getCountryButtonLabel(cKey))}</b> deleted!`)
              : await buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, `✅ All numbers in <b>${escapeHtml(getCountryButtonLabel(cKey))}</b> deleted!`);
            await tg.safeEditMessage(chatId, msgId, backView.text, backView.kb);
          } else {
            await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
          }
        }
      } else if (data.startsWith("adm_rem_pg|")) {
        const [, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        if (!cKey) {
          const view = await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 1, 0);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const pg = await db.getNumbersPage(svc, cKey, 12, curPage * 12);
          if (!pg.rows.length) {
            const view = await buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, curPage, "⚠️ Page already empty.");
            await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
          } else {
            await tg.safeEditMessage(
              chatId,
              msgId,
              `⚠️ <b>Confirm Delete Page Numbers</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Extra:</b> ${escapeHtml(getCountryButtonLabel(cKey))}\n• <b>Page ${curPage + 1}:</b> <b>${pg.rows.length}</b>টি নাম্বার\n\nআপনি কি এই পেজের সবগুলো (${pg.rows.length}টি) নাম্বার ডিলিট করতে চান?`,
              ikb([
                [btn(`✅ হ্যাঁ, ${pg.rows.length}টি ডিলিট করুন`, { callback_data: `adm_rem_pg_ok|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "danger" })],
                [btn("❌ বাতিল", { callback_data: `adm_rem_e1|${svc}|${gIdx}|${eIdx}|${curPage}`, style: "primary" })],
              ])
            );
          }
        }
      } else if (data.startsWith("adm_rem_pg_ok|")) {
        const [, svc, gStr, eStr, pStr = "0"] = data.split("|");
        const gIdx = parseInt(gStr, 10), eIdx = parseInt(eStr, 10), curPage = parseInt(pStr, 10) || 0;
        const groups = getServiceCountryGroups(await db.getCountryCounts(svc));
        const grp = groups[gIdx];
        const cKey = grp?.items?.[eIdx]?.[0];
        if (!cKey) {
          const view = await buildRemoveCountryExtrasView(db, svc, gIdx, platforms, 1, 0);
          await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
        } else {
          const pg = await db.getNumbersPage(svc, cKey, 12, curPage * 12);
          const del = await db.removeNumbersByIds(pg.rows.map((r) => r.id), svc, cKey, ctx);
          const view = await buildRemoveCountryNumbersView(db, svc, cKey, gIdx, eIdx, curPage, `✅ Deleted <b>${del}</b> numbers!`);
          if (view.total <= 0) {
            const nextGroups = getServiceCountryGroups(await db.getCountryCounts(svc));
            const nextGIdx = grp ? nextGroups.findIndex((x) => x.gid === grp.gid) : -1;
            const backView = nextGIdx >= 0
              ? await buildRemoveCountryExtrasView(db, svc, nextGIdx, platforms, 1, 0, `✅ All numbers in <b>${escapeHtml(getCountryButtonLabel(cKey))}</b> deleted!`)
              : await buildRemoveServiceCountriesView(db, svc, platforms, 1, 0, `✅ All numbers in <b>${escapeHtml(getCountryButtonLabel(cKey))}</b> deleted!`);
            await tg.safeEditMessage(chatId, msgId, backView.text, backView.kb);
          } else {
            await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
          }
        }
      } else if (data.startsWith("adm_rem_cty|")) {
        const [, svc, c] = data.split("|");
        const cnt = await db.countCountryStock(svc, c);
        await tg.safeEditMessage(
          chatId,
          msgId,
          `⚠️ <b>Confirm Delete Country</b>\n\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Country:</b> ${escapeHtml(getCountryButtonLabel(c))}\n• <b>Numbers:</b> <b>${cnt}</b>টি\n\nডিলিট করতে কনফার্ম করুন:`,
          ikb([
            [btn(`✅ হ্যাঁ, ডিলিট করুন`, { callback_data: `adm_rem_cty_ok|${svc}|${c}`, style: "danger" })],
            [btn("❌ বাতিল", { callback_data: `adm_rem_svc|${svc}|0|0`, style: "primary" })],
          ])
        );
      } else if (data.startsWith("adm_rem_cty_ok|")) {
        const [, svc, c] = data.split("|"), rem = await db.removeNumbersByCountry(svc, c, ctx);
        const view = await buildRemoveServiceCountriesView(db, svc, platforms, 0, 0, `✅ Removed <b>${rem}</b> numbers.`);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_allremove") {
        const sum = await db.getAllNumbersSummary();
        let tot = 0; for (const cm of Object.values(sum || {})) for (const v of Object.values(cm || {})) tot += Number(v || 0);
        await tg.safeEditMessage(chatId, msgId, `⚠️ <b>Clear ALL Numbers?</b>\n\nস্টকে থাকা সব সার্ভিস ও দেশের মোট <b>${tot}</b>টি নাম্বার একসাথে ডিলিট হয়ে যাবে!`, ikb([
          [btn(`✅ হ্যাঁ, সব (${tot}) ডিলিট করুন`, { callback_data: "adm_allremove_ok", style: "danger" })],
          [btn("❌ বাতিল", { callback_data: "adm_remove", style: "primary" })],
        ]));
      } else if (data === "adm_allremove_ok") {
        await db.d1.prepare("DELETE FROM numbers").run();
        await db._updateNumSummary((sum) => { for (const k of Object.keys(sum)) delete sum[k]; }, ctx);
        await tg.safeEditMessage(chatId, msgId, "✅ All numbers cleared.", numbersMenuKb(walletConfig));
      } else if (data === "adm_stats") {
        const [totU, sum, evRow] = await Promise.all([db.countUsers(), db.getAllNumbersSummary(), db.d1.prepare("SELECT COUNT(*) as cnt FROM otp_events WHERE ts >= ?").bind(nowTs() - 86400).first()]);
        let totN = 0; for (const cm of Object.values(sum)) for (const c of Object.values(cm)) totN += c;
        await tg.safeEditMessage(chatId, msgId, `<blockquote>📊 <b>Stats</b>\n👥 Users: ${totU}\n📱 Numbers: ${totN}\n🔐 OTPs (24h): ${Number(evRow?.cnt || 0)}</blockquote>`, ikb([[btn("🔄 Refresh", { callback_data: "adm_stats", style: "primary" })], [btn("🔙 Back", { callback_data: "adm_menu_stats", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_withdraw_requests") {
        const view = await buildAdminWithdrawHistoryView(db, walletConfig, "pending_manual", 0, null);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_wd_history|")) {
        const [, filter, pStr] = data.split("|");
        const view = await buildAdminWithdrawHistoryView(db, walletConfig, filter || "all", parseInt(pStr, 10) || 0, null);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_wd_detail|")) {
        const [, wId, backTag] = data.split("|");
        const curW = await db.getWithdrawal(wId);
        if (!curW) { await tg.sendMessage(chatId, "❌ Withdrawal record not found."); return new Response("OK"); }
        const wu = await db.getUser(curW.user_id);
        await tg.safeEditMessage(chatId, msgId, formatAdminWithdrawCard(curW, wu, walletConfig), adminWithdrawCardKb(curW, wu, curW.status === "pending_manual", backTag || ""));
      } else if (data.startsWith("wd_approve|")) {
        const [, wId, backTag] = data.split("|");
        const curW = await db.getWithdrawal(wId);
        if (!curW) { await tg.sendMessage(chatId, "❌ Withdrawal record not found."); return new Response("OK"); }
        const wu = await db.getUser(curW.user_id);
        if (curW.status !== "pending_manual") {
          await tg.safeEditMessage(chatId, msgId, formatAdminWithdrawCard(curW, wu, walletConfig), adminWithdrawCardKb(curW, wu, false, backTag || ""));
          return new Response("OK");
        }
        const w = await db.updateWithdrawal(wId, { status: "completed", processed_at: nowTs(), processed_by: String(uid) });
        if (w) {
          const uCur = getUserCurrency(wu, walletConfig);
          await Promise.all([
            tg.sendMessage(w.user_id, `✅ Withdrawal <code>${w.id}</code> (${fmtDualCurrency(w.amount, uCur, walletConfig)}) via <b>${escapeHtml(w.method)}</b> (<code>${escapeHtml(resolveWdAccount(w, wu))}</code>) approved!`).catch(() => {}),
            tg.safeEditMessage(chatId, msgId, formatAdminWithdrawCard(w, wu, walletConfig), adminWithdrawCardKb(w, wu, false, backTag || "")),
            syncWithdrawNewsChannelPost(db, tg, w, wu, walletConfig, true),
          ]);
        }
      } else if (data.startsWith("wd_reject|")) {
        const [, wId, backTag] = data.split("|");
        const w = await db.getWithdrawal(wId);
        if (!w) { await tg.sendMessage(chatId, "❌ Withdrawal record not found."); return new Response("OK"); }
        const u = await db.getUser(w.user_id);
        if (w.status !== "pending_manual") {
          await tg.safeEditMessage(chatId, msgId, formatAdminWithdrawCard(w, u, walletConfig), adminWithdrawCardKb(w, u, false, backTag || ""));
          return new Response("OK");
        }
        const updated = await db.updateWithdrawal(w.id, { status: "rejected", processed_at: nowTs(), processed_by: String(uid) });
        if (u) { u.balance = Number((Number(u.balance || 0) + Number(w.amount || 0)).toFixed(4)); await db.saveUser(w.user_id, u); }
        const uCur = getUserCurrency(u, walletConfig);
        const finalRejected = updated || { ...w, status: "rejected" };
        await Promise.all([
          tg.sendMessage(w.user_id, `❌ Withdrawal <code>${w.id}</code> (${fmtDualCurrency(w.amount, uCur, walletConfig)}) declined &amp; refunded to your wallet.\n💰 <b>Balance:</b> ${fmtDualCurrency(u?.balance || 0, uCur, walletConfig)}`).catch(() => {}),
          tg.safeEditMessage(chatId, msgId, formatAdminWithdrawCard(finalRejected, u, walletConfig), adminWithdrawCardKb(updated || w, u, false, backTag || "")),
          syncWithdrawNewsChannelPost(db, tg, finalRejected, u, walletConfig, true),
        ]);
      } else if (data === "adm_rate_settings") {
        const rows = Object.keys(platforms).map((s) => {
          const cCnt = Object.keys(findMatchedServiceRateObj(walletConfig, s)?.country || {}).length;
          const cTag = cCnt > 0 ? ` • ${cCnt} 🌍` : "";
          return [btn(`${getDefaultServiceNormalIcon(s, platforms)} ${s} (৳${Number(findMatchedServiceRateObj(walletConfig, s)?.global ?? 0.5).toFixed(2)}${cTag})`, { callback_data: `adm_rate_svc|${s}` })];
        });
        rows.push([btn("🔙 Back", { callback_data: "adm_reward_menu", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, "💵 <b>Select Service</b>\n\nযেকোনো সার্ভিসে ট্যাপ করে গ্লোবাল রেট বা আলাদা আলাদা কান্ট্রি রেট সেট করুন:", ikb(rows));
      } else if (data.startsWith("adm_rate_svc|")) {
        const svc = data.slice("adm_rate_svc|".length);
        const view = buildServiceRateDetailView(svc, walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data.startsWith("adm_rate_g|")) {
        const svc = data.slice("adm_rate_g|".length);
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_set_rate", service: svc }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, `💵 Enter new Global BDT rate for <b>${escapeHtml(svc)}</b>:\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_rate_pc|")) {
        const svc = data.slice("adm_rate_pc|".length);
        const [cmap, u] = await Promise.all([db.getCountryCounts(svc), ensureAdminUserRecord(db, uid, call.from)]);
        const stockedKeys = Object.keys(cmap || {});
        const savedKeys = getSelectedAdminCountries(walletConfig).map((c) => c.code);
        const allKeys = [...new Set([...stockedKeys, ...savedKeys])];
        u.rate_pick_ctx = { svc, codes: allKeys };
        await db.saveUser(uid, u);
        const rows = [[btn("✏️ Type Country Name / Code", { callback_data: `adm_rate_tc|${svc}`, style: "success" })]];
        for (let i = 0; i < allKeys.length && i < 40; i += 2) {
          rows.push(allKeys.slice(i, i + 2).map((ck, j) => {
            const idx = i + j;
            const info = getCountryRateInfo(walletConfig, svc, ck);
            return btn(`${getCountryButtonLabel(ck)} (৳${info.rate.toFixed(2)})`, { callback_data: `adm_rate_pk|${idx}`, style: info.isCustom ? "success" : "primary" });
          }));
        }
        rows.push([btn("🔙 Back", { callback_data: `adm_rate_svc|${svc}`, icon_custom_emoji_id: CUSTOM_EMOJIS.back })]);
        await tg.safeEditMessage(chatId, msgId, `🌍 <b>Select Country for ${escapeHtml(svc)} Rate</b>\n\nযেকোনো কান্ট্রিতে ট্যাপ করুন অথবা <b>✏️ Type Country</b> চাপুন:`, ikb(rows));
      } else if (data.startsWith("adm_rate_pk|")) {
        const idx = parseInt(data.slice("adm_rate_pk|".length), 10);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const rc = u.rate_pick_ctx || {};
        const ck = rc.codes?.[idx];
        if (!rc.svc || !ck) { await tg.safeEditMessage(chatId, msgId, "⚠️ Session expired.", ikb([[btn("💵 Back", { callback_data: "adm_rate_settings" })]])); return new Response("OK"); }
        const info = getCountryRateInfo(walletConfig, rc.svc, ck);
        u.pending_action = { action: "adm_set_cty_rate", service: rc.svc, country: ck, provider: "", returnToUpload: false };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `💰 <b>Set Country Rate</b>\n• <b>Service:</b> ${escapeHtml(rc.svc)}\n• <b>Country:</b> ${escapeHtml(getCountryButtonLabel(ck))}\n• <b>Current:</b> <code>৳${info.rate.toFixed(2)} BDT</code>\n\nনতুন রেট (৳ BDT) লিখুন অথবা ডিফল্টে ফিরতে <code>reset</code> লিখুন:\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_rate_tc|")) {
        const svc = data.slice("adm_rate_tc|".length);
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_rate_type_cty", service: svc };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `✏️ <b>${escapeHtml(svc)}</b>-এর যে দেশের রেট সেট করতে চান, তার নাম বা কোড লিখুন (যেমন <code>Italy</code>, <code>39</code>, <code>Italy High</code>, বা <code>880</code>):\n\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_re|")) {
        const [, svc, cKey] = data.split("|");
        const u = await ensureAdminUserRecord(db, uid, call.from);
        const info = getCountryRateInfo(walletConfig, svc, cKey);
        u.pending_action = { action: "adm_set_cty_rate", service: svc, country: cKey, provider: "", returnToUpload: false };
        await db.saveUser(uid, u);
        await tg.sendMessage(chatId, `💰 <b>Edit Country Rate</b>\n• <b>Service:</b> ${escapeHtml(svc)}\n• <b>Country:</b> ${escapeHtml(getCountryButtonLabel(cKey))}\n• <b>Current:</b> <code>৳${info.rate.toFixed(2)} BDT</code>\n\nনতুন রেট (৳ BDT) লিখুন অথবা ডিফল্টে ফিরতে <code>reset</code> লিখুন:\nSend /cancel to abort.`);
      } else if (data.startsWith("adm_rr|")) {
        const [, svc, cKey] = data.split("|");
        if (walletConfig.service_rates?.[svc]?.country) delete walletConfig.service_rates[svc].country[cKey];
        await db.saveWalletConfig(walletConfig);
        const view = buildServiceRateDetailView(svc, walletConfig, platforms);
        await tg.safeEditMessage(chatId, msgId, view.text, view.kb);
      } else if (data === "adm_announcement") {
        const u = await ensureAdminUserRecord(db, uid, call.from);
        u.pending_action = { action: "adm_announcement" }; await db.saveUser(uid, u);
        await tg.sendMessage(chatId, "📣 <b>Send Announcement to All Users</b>\n\nসব ইউজারের ইনবক্সে পাঠানোর জন্য আপনার <b>টেক্সট, ছবি, ভিডিও, ডকুমেন্ট বা ফরওয়ার্ড করা যেকোনো পোস্ট</b> এখানে পাঠান:\n\n<i>• বাতিল করতে /cancel লিখুন</i>");
      } else if (data === "adm_announce_send") {
        const u = await db.getUser(uid);
        const draft = u?.draft_announcement;
        const textDraft = typeof draft === "string" ? draft.trim() : (draft?.kind === "text" ? String(draft.text || "").trim() : "");
        const isCopyDraft = Boolean(draft && typeof draft === "object" && draft.kind === "copy" && draft.message_id);
        if (!textDraft && !isCopyDraft) {
          await tg.safeEditMessage(chatId, msgId, "⚠️ Announcement draft not found or expired.", ikb([[btn("📣 New Announcement", { callback_data: "adm_announcement", style: "success" })], [btn("🔙 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          return new Response("OK");
        }
        u.draft_announcement = "";
        u.pending_action = null;
        await db.saveUser(uid, u);
        const annKb = ikb([[btn("📱 Get Number", { callback_data: "get_number", style: "success" }), btn("📊 Live Traffic", { callback_data: "refresh_traffic", style: "primary" })]]);
        const sendOne = isCopyDraft
          ? (id) => tg.copyMessage(id, draft.from_chat_id, draft.message_id, { reply_markup: annKb })
          : (() => {
            const annHtml = `<blockquote>📣 <b>ANNOUNCEMENT</b>\n\n${escapeHtml(textDraft)}</blockquote>`;
            return (id) => tg.sendMessage(id, annHtml, { reply_markup: annKb });
          })();
        if (ctx?.waitUntil) {
          await tg.safeEditMessage(chatId, msgId, "🚀 <b>Sending Announcement to all users...</b>\n\nসব ইউজারের ইনবক্সে পাঠানো শেষ হলে এখানে রিপোর্ট দেওয়া হবে।", ikb([[btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
          ctx.waitUntil(deliverToAllUsers(db, tg, sendOne, chatId, "📣 Announcement"));
        } else {
          const r = await deliverToAllUsers(db, tg, sendOne);
          await tg.safeEditMessage(chatId, msgId, `✅ <b>Announcement Delivered!</b>\n👥 Sent to <b>${r.sent}/${r.total}</b> users.`, ikb([[btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
        }
      } else if (data === "adm_announce_cancel") {
        const u = await db.getUser(uid);
        if (u) { u.draft_announcement = ""; u.pending_action = null; await db.saveUser(uid, u); }
        await tg.safeEditMessage(chatId, msgId, "❌ Announcement cancelled.", ikb([[btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]));
      } else if (data === "adm_search_user") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_search_user" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "🔍 Enter User ID or @username:");
      } else if (data === "adm_otp_api_add") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_otp_api_add" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "📥 Send: <code>Name | URL | Token</code>");
      } else if (data === "adm_otp_api_poll") {
        const logs = [];
        const [activeSet, cnt] = await Promise.all([db.getActiveSoldLast4Set(nowTs(), true), pollOtpInboxApis(db, tg, walletConfig, platforms, true, logs, ctx)]);
        await tg.sendMessage(chatId, `🔄 <b>Polled APIs. Delivered: ${cnt}</b>\n📱 <b>Active Unexpired Sold Numbers:</b> ${activeSet.size}\n\n${logs.length ? logs.join("\n") : "<i>No APIs configured yet.</i>"}`);
      } else if (data === "adm_backup_export") {
        const [allUsers, wdRes, otpRes, providers, leaderboard] = await Promise.all([
          db.getAllUsers(),
          db.d1.prepare("SELECT * FROM withdrawals").all(),
          db.d1.prepare("SELECT ts, country, service, user_id, inbox, number, code, sms, digits, lang, duplicate FROM otp_events ORDER BY id DESC LIMIT 10000").all(),
          db.getProviders(),
          db.getLeaderboard(),
        ]);
        const payload = {
          exported_at: nowTs(),
          version: 2,
          users: allUsers,
          withdrawals: wdRes?.results || [],
          otp_events: otpRes?.results || [],
          wallet_config: walletConfig,
          platforms,
          providers,
          leaderboard,
        };
        const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
        await tg.sendDocument(chatId, bytes, `bot_full_backup_${nowTs()}.json`, `📦 <b>Full D1 Backup</b>\n👥 Users: ${Object.keys(allUsers).length}\n💳 Withdrawals: ${(wdRes?.results || []).length}\n📩 OTP Events: ${(otpRes?.results || []).length}`);
      } else if (data === "adm_backup_import") {
        const u = await db.getUser(uid); if (u) { u.pending_action = { action: "adm_backup_import" }; await db.saveUser(uid, u); }
        await tg.sendMessage(chatId, "📥 <b>Import Backup</b>\n\nUpload your previously exported <code>.json</code> backup file to restore all users, balances, wallets, settings, and history.\n\nSend /cancel to abort.");
      } else if (data === "adm_cleanup_now") {
        await Promise.all([db.cleanupExpiredSold(), db.cleanupSeenApiMsgs()]);
        await tg.safeEditMessage(chatId, msgId, "✅ Expired sold numbers & API cache cleaned (OTP history preserved).", adminPanelKb(uid, env, walletConfig));
      }
    }
    return new Response("OK");
  }

  const msg = update.message || update.channel_post;
  if (!msg) return new Response("OK");
  const sourceChatId = String(walletConfig.otp_source_chat_id || env.OTP_SOURCE_CHAT_ID || "");
  if (String(msg.chat?.id) === sourceChatId) {
    const txt = msg.text || msg.caption || "";
    const cands = extractNumberCandidates(txt), code = extractOtpCode(txt, cands), sms = extractSmsBody(txt);
    const m = /\b(WHATSAPP|TELEGRAM|GOOGLE|FACEBOOK|TIKTOK|INSTAGRAM|IMO)\b/i.exec(txt);
    const svc = m ? normalizeServiceName(m[1]) : "Unknown";
    const evTag = `tg_${msg.chat.id}_${msg.message_id}`;
    for (const num of cands) if (await deliverVerifiedOtp(db, tg, walletConfig, platforms, num, svc, code || "N/A", sms, evTag, ctx)) break;
    return new Response("OK");
  }

  if (msg.chat?.type !== "private") {
    const gCmd = String(msg.text || "").trim().split(/\s+/)[0].split("@")[0].toLowerCase();
    if (gCmd === "/id") {
      await tg.sendMessage(msg.chat.id, `🆔 Chat: <code>${msg.chat.id}</code>`);
    } else if (gCmd === "/setotpgroup" && msg.from && isAdminUser(String(msg.from.id), env, walletConfig)) {
      if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
      if (!walletConfig.channel_logs.otp_group) walletConfig.channel_logs.otp_group = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
      walletConfig.channel_logs.otp_group.chat_id = String(msg.chat.id);
      walletConfig.channel_logs.otp_group.enabled = true;
      walletConfig.channel_logs.otp_group.manually_disabled = false;
      if (!walletConfig.channel_logs.otp_group.channel_url && msg.chat.username) {
        walletConfig.channel_logs.otp_group.channel_url = `https://t.me/${msg.chat.username}`;
      }
      if (walletConfig.channel_logs.otp_group.channel_url) walletConfig.show_otp_group_btn = true;
      await db.saveWalletConfig(walletConfig);
      await tg.sendMessage(msg.chat.id, `✅ এই গ্রুপটি (<code>${msg.chat.id}</code>) এখন সব ইউজারের <b>Live Masked OTP Feed</b>-এর জন্য সেট হয়েছে!`);
    } else if (gCmd === "/setnewschannel" && (msg.chat?.type === "channel" || (msg.from && isAdminUser(String(msg.from.id), env, walletConfig)))) {
      if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
      if (!walletConfig.channel_logs.withdraw) walletConfig.channel_logs.withdraw = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
      walletConfig.channel_logs.withdraw.chat_id = String(msg.chat.id);
      walletConfig.channel_logs.withdraw.enabled = true;
      walletConfig.channel_logs.withdraw.manually_disabled = false;
      if (!walletConfig.channel_logs.withdraw.channel_url && msg.chat.username) {
        walletConfig.channel_logs.withdraw.channel_url = `https://t.me/${msg.chat.username}`;
      }
      await db.saveWalletConfig(walletConfig);
      await tg.sendMessage(msg.chat.id, `✅ এই চ্যানেলটি (<code>${msg.chat.id}</code>) এখন <b>Withdraw News Channel</b> হিসেবে সেট হয়েছে! ইউজার উইথড্র করলে অটো নোটিফিকেশন এখানে আসবে।`);
    }
    return new Response("OK");
  }

  const uid = String(msg.from.id), chatId = msg.chat.id, text = (msg.text || "").trim(), adminId = String(env.ADMIN_ID || "5806585314");

  // Commands
  if (text.startsWith("/")) {
    const cmd = text.split(/\s+/)[0].split("@")[0].toLowerCase();
    if (cmd === "/start") {
      const arg = text.split(/\s+/)[1] || "";
      let u = await db.getUser(uid);
      const name = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(" ") || msg.from.username || "User";
      if (!u) {
        u = { uid, name, username: msg.from.username || "", joined: 0, last_seen: nowTs(), balance: 0, referred_by: null, referral_count: 0, referral_earnings: 0, referred_users: [], service: "Facebook", country: "", pending_action: null, wallets: {}, otps: {}, auto_withdraw_history: {} };
        if (arg.startsWith("ref_")) {
          const rId = arg.slice(4); const rU = await db.getUser(rId);
          if (rU && rId !== uid) {
            u.referred_by = rId;
            rU.referral_count = (rU.referral_count || 0) + 1;
            await db.saveUser(rId, rU);
            await tg.sendMessage(rId, `🎉 <b>New Referral Joined!</b>\n👤 ${escapeHtml(name)} joined using your link.\n💰 You will earn <b>${Number(walletConfig.referral_percent ?? 5)}%</b> commission on their OTPs!`).catch(() => {});
          }
        }
        await db.saveUser(uid, u);
      } else {
        const now = nowTs();
        if ((now - Number(u.last_seen || 0)) > 120 || u.name !== name) {
          u.last_seen = now; u.name = name;
          const p = db.saveUser(uid, u);
          if (ctx?.waitUntil) ctx.waitUntil(p); else await p;
        }
      }
      const forceJoinCheck = !u?.joined || (nowTs() - Number(u.joined || 0)) >= 180;
      if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx, forceJoinCheck))) return new Response("OK");
      if (arg.startsWith("d_")) {
        const p = arg.slice(2), idx = p.indexOf("_");
        if (idx > 0) { await deliverNumbersToUser(db, tg, chatId, null, uid, normalizeServiceName(p.slice(0, idx)), p.slice(idx + 1), walletConfig, platforms, ctx); return new Response("OK"); }
      }
      await tg.sendMessage(chatId, `${tgEmoji("4918354603281482671", "👋")}ʜᴇʟʟᴏ &amp; ᴡᴇʟᴄᴏᴍᴇ <b>${escapeHtml(name)}</b>${tgEmoji("6192529992501437323", "💌")}\n${tgEmoji("6190485871536384315", "📞")}ɢᴇᴛ ꜰʀᴇᴇ ᴠɪʀᴛᴜᴀʟ ɴᴜᴍʙᴇʀꜱ\n${tgEmoji("6190482250878952084", "⚡️")}ꜰᴀꜱᴛ &amp; ꜱɪᴍᴘʟᴇ ꜱᴍꜱ ꜱᴇʀᴠɪᴄᴇ${tgEmoji("6190447113751504647", "✅")}`, { reply_markup: mainMenuKb(isAdminUser(uid, env, walletConfig), canShowClaimBonus(u, walletConfig), globalThis._appOrigin, uid) });
      return new Response("OK");
    }
    if (cmd === "/admin" && isAdminUser(uid, env, walletConfig)) {
      await tg.sendMessage(chatId, "👑 <b>Admin Control Hub</b>", { reply_markup: adminPanelKb(uid, env, walletConfig) });
      return new Response("OK");
    }
    if (cmd === "/profile" || cmd === "/me") {
      if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx, false))) return new Response("OK");
      await tg.sendMessage(chatId, await formatProfileStatusMessage(db, uid, walletConfig, platforms), { reply_markup: profileViewKb(walletConfig, await db.getUser(uid)) });
      return new Response("OK");
    }
    if ((cmd === "/testotp" || cmd === "/simotp") && isAdminUser(uid, env, walletConfig)) {
      const [, num, code, svc = "Facebook"] = text.split(/\s+/);
      const ok = num && code ? await deliverVerifiedOtp(db, tg, walletConfig, platforms, num, normalizeServiceName(svc), code, `Test OTP: ${code}`) : false;
      await tg.sendMessage(chatId, ok ? `✅ Delivered ${code} to ${num}` : "⚠️ Usage: /testotp <num> <code> [service]");
      return new Response("OK");
    }
    if (cmd === "/cancel") {
      const u = await db.getUser(uid); if (u) { u.pending_action = null; await db.saveUser(uid, u); }
      await tg.sendMessage(chatId, "❌ Cancelled.");
      return new Response("OK");
    }
  }

  // Reply-keyboard buttons
  if (text.includes("𝐆𝐞𝐭 𝐍𝐮𝐦𝐛𝐞𝐫") || text.toUpperCase().includes("GET NUMBER")) {
    if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx))) return new Response("OK");
    await tg.sendMessage(chatId, `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.get_number, "📱")} Select a Service</b></blockquote>`, { reply_markup: servicesKbAvailable(await db.getAllNumbersSummary(), walletConfig, platforms) });
    return new Response("OK");
  }
  if (text.includes("𝐋𝐢𝐯𝐞 𝐓𝐫𝐚𝐟𝐟𝐢𝐜") || text.toUpperCase().includes("LIVE TRAFFIC") || text.toLowerCase() === "/traffic") {
    const tStats = await getTrafficStats(db, walletConfig);
    let res = await tg.sendMessage(chatId, tStats, { reply_markup: trafficViewKb(globalThis._appOrigin, false, uid) });
    if (!res?.ok && Number(res?.error_code) === 400) res = await tg.sendMessage(chatId, tStats, { reply_markup: trafficViewKb(globalThis._appOrigin, true, uid) });
    if (!res?.ok && Number(res?.error_code) === 400) await tg.sendMessage(chatId, tStats);
    return new Response("OK");
  }
  if (text.includes("𝐖𝐚𝐥𝐥𝐞𝐭") || text.toUpperCase().includes("WALLET")) {
    await tg.sendMessage(chatId, await formatWalletMessage(db, uid, walletConfig), { reply_markup: walletViewKb(walletConfig, await db.getUser(uid)) });
    return new Response("OK");
  }
  if (text.toUpperCase().includes("CLAIM BONUS") || text === "/bonus") {
    if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx))) return new Response("OK");
    const bu = await db.getUser(uid);
    if (!canShowClaimBonus(bu, walletConfig)) {
      await tg.sendMessage(chatId, "🔴 <i>Claim Bonus is currently disabled by Admin.</i>", { reply_markup: mainMenuKb(isAdminUser(uid, env, walletConfig), false, globalThis._appOrigin, uid) });
      return new Response("OK");
    }
    const bonusKb = claimBonusKb(bu, walletConfig);
    await tg.sendMessage(chatId, await formatClaimBonusMessage(db, uid, walletConfig), bonusKb ? { reply_markup: bonusKb } : {});
    return new Response("OK");
  }
  if (text.includes("𝐋𝐞𝐚𝐝𝐞𝐫𝐛𝐨𝐚𝐫𝐝") || text.toUpperCase().includes("LEADERBOARD")) {
    const [t] = await formatLeaderboardMessage(db, uid, tg);
    let res = await tg.sendMessage(chatId, t, { reply_markup: leaderboardViewKb(globalThis._appOrigin, false, uid) });
    if (!res?.ok && Number(res?.error_code) === 400) res = await tg.sendMessage(chatId, t, { reply_markup: leaderboardViewKb(globalThis._appOrigin, true, uid) });
    if (!res?.ok && Number(res?.error_code) === 400) await tg.sendMessage(chatId, t);
    return new Response("OK");
  }
  if (text.toUpperCase().includes("PROFILE STATUS") || text === "/profile" || text === "/me") {
    if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig))) return new Response("OK");
    await tg.sendMessage(chatId, await formatProfileStatusMessage(db, uid, walletConfig, platforms), { reply_markup: profileViewKb(walletConfig, await db.getUser(uid)) });
    return new Response("OK");
  }
  if (text.includes("𝐒𝐮𝐩𝐩𝐨𝐫𝐭") || text.toUpperCase().includes("SUPPORT")) {
    const mainChUrl = getMainChannelUrl(walletConfig);
    const liveSupUrl = getLiveSupportUrl(walletConfig);
    const supBtn = liveSupUrl
      ? btn("💬 Live Support Chat", { url: liveSupUrl, style: "success" })
      : btn("💬 Live Support Chat", { callback_data: "start_live_support", style: "success" });
    const supRows = [[supBtn]];
    if (mainChUrl) supRows.push([btn("📢 Main Channel", { url: mainChUrl })]);
    await tg.sendMessage(chatId, `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.support_pro, "❓")} Help & Support</b></blockquote>`, { reply_markup: ikb(supRows) });
    return new Response("OK");
  }
  if (text.includes("𝐌𝐞𝐭𝐡𝐨𝐝") || text.toUpperCase() === "METHOD" || text === "🎬 Method" || text === "📹 Method" || text.toLowerCase() === "/method") {
    if (!(await ensureMembership(uid, chatId, null, db, tg, env, walletConfig, ctx))) return new Response("OK");
    await openMethodHubForUser(db, tg, chatId, uid, env, walletConfig, platforms);
    return new Response("OK");
  }
  if ((text.includes("𝐀𝐝𝐦𝐢𝐧 𝐏𝐚𝐧𝐞𝐥") || text.toUpperCase().includes("ADMIN PANEL")) && isAdminUser(uid, env, walletConfig)) {
    await tg.sendMessage(chatId, "👑 <b>Admin Control Hub</b>", { reply_markup: adminPanelKb(uid, env, walletConfig) });
    return new Response("OK");
  }

  // Admin live support reply
  if (isAdminUser(uid, env, walletConfig) && msg.reply_to_message) {
    const target = await db.getSupportMap(msg.reply_to_message.message_id);
    if (target) {
      if (msg.text) await tg.sendMessage(target, `💬 <b>Admin Reply:</b>\n\n${escapeHtml(msg.text)}`);
      else await tg.copyMessage(target, chatId, msg.message_id);
      await tg.sendMessage(chatId, `✅ Reply sent to <code>${target}</code>`);
      return new Response("OK");
    }
  }

  // Pending actions & file upload
  const u = await db.getFreshUser(uid), pa = u?.pending_action;
  if (!pa) return new Response("OK");

  if (msg.document && pa.action === "adm_backup_import" && isAdminUser(uid, env, walletConfig)) {
    const f = await tg.getFile(msg.document.file_id);
    if (!f.ok) { await tg.sendMessage(chatId, "❌ Failed to fetch file from Telegram."); return new Response("OK"); }
    try {
      const bytes = await tg.downloadFile(f.result.file_path);
      const data = JSON.parse(new TextDecoder().decode(bytes));
      let uCount = 0, wCount = 0, oCount = 0;

      if (data.wallet_config) await db.saveWalletConfig(data.wallet_config);
      if (data.platforms) await db.savePlatforms(data.platforms);
      if (data.providers) await db.saveProviders(data.providers);
      if (data.leaderboard) await db.saveLeaderboard(data.leaderboard);

      if (data.users && typeof data.users === "object") {
        const entries = Object.entries(data.users);
        const known = new Set(["uid", "name", "username", "joined", "last_seen", "balance", "referred_by", "referral_count", "referral_earnings", "referred_users", "service", "country", "pending_action", "wallets", "otps", "auto_withdraw_history"]);
        const stmt = db.d1.prepare(`INSERT INTO users (uid, name, username, joined, last_seen, balance, referred_by, referral_count, referral_earnings, referred_users, service, country, pending_action, wallets, otps, auto_withdraw_history, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name, username=excluded.username, joined=excluded.joined, last_seen=excluded.last_seen, balance=excluded.balance, referred_by=excluded.referred_by, referral_count=excluded.referral_count, referral_earnings=excluded.referral_earnings, referred_users=excluded.referred_users, service=excluded.service, country=excluded.country, wallets=excluded.wallets, otps=excluded.otps, auto_withdraw_history=excluded.auto_withdraw_history, extra=excluded.extra`);
        for (let i = 0; i < entries.length; i += 40) {
          const batch = entries.slice(i, i + 40).map(([k, uObj]) => {
            const extra = {};
            for (const [ek, ev] of Object.entries(uObj || {})) if (!known.has(ek)) extra[ek] = ev;
            return stmt.bind(String(uObj.uid || k), uObj.name || "", uObj.username || "", uObj.joined || 0, uObj.last_seen || 0, Number(uObj.balance || 0), uObj.referred_by ? String(uObj.referred_by) : null, Number(uObj.referral_count || 0), Number(uObj.referral_earnings || 0), JSON.stringify(uObj.referred_users || []), uObj.service || "Facebook", uObj.country || "", null, JSON.stringify(uObj.wallets || {}), JSON.stringify(uObj.otps || {}), JSON.stringify(uObj.auto_withdraw_history || {}), JSON.stringify(extra));
          });
          await db.d1.batch(batch);
          uCount += batch.length;
        }
      }

      if (Array.isArray(data.withdrawals) && data.withdrawals.length) {
        const wStmt = db.d1.prepare("INSERT OR IGNORE INTO withdrawals (id, user_id, method, amount, account, status, ts, type, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        for (let i = 0; i < data.withdrawals.length; i += 50) {
          const batch = data.withdrawals.slice(i, i + 50).map((w) => wStmt.bind(String(w.id), String(w.user_id), w.method || "", Number(w.amount || 0), w.account || "", w.status || "completed", w.ts || 0, w.type || "manual", w.extra || "{}"));
          await db.d1.batch(batch);
          wCount += batch.length;
        }
      }

      if (Array.isArray(data.otp_events) && data.otp_events.length) {
        const existingOtp = await db.d1.prepare("SELECT COUNT(*) as cnt FROM otp_events").first();
        if (!existingOtp || Number(existingOtp.cnt) === 0) {
          const oStmt = db.d1.prepare("INSERT INTO otp_events (ts, country, service, user_id, inbox, number, code, sms, digits, lang, duplicate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
          for (let i = 0; i < data.otp_events.length; i += 50) {
            const batch = data.otp_events.slice(i, i + 50).map((ev) => oStmt.bind(ev.ts || 0, ev.country || "", ev.service || "", ev.user_id ? String(ev.user_id) : null, ev.inbox ? 1 : 0, ev.number || "", ev.code || "", ev.sms || "", ev.digits || 0, ev.lang || "", ev.duplicate ? 1 : 0));
            await db.d1.batch(batch);
            oCount += batch.length;
          }
        }
      }

      await db.getAllNumbersSummary(true);
      u.pending_action = null; await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ <b>Backup Restored Successfully!</b>\n\n👥 <b>Users Restored:</b> ${uCount}\n💳 <b>Withdrawals Restored:</b> ${wCount}\n📩 <b>OTP Events Restored:</b> ${oCount}\n⚙️ <b>Settings, Services &amp; Leaderboard Restored!</b>`, { reply_markup: adminPanelKb(uid, env, walletConfig) });
    } catch (err) {
      await tg.sendMessage(chatId, `❌ <b>Import Failed:</b> ${escapeHtml(err.message)}`);
    }
    return new Response("OK");
  }

  if (msg.document && pa.action === "add_numbers_upload" && isAdminUser(uid, env, walletConfig)) {
    try {
      const f = await tg.getFile(msg.document.file_id);
      if (!f?.ok || !f?.result?.file_path) {
        await tg.sendMessage(chatId, `❌ ফাইল ডাউনলোড করা যায়নি (${escapeHtml(f?.description || "Telegram getFile failed")})।`);
        return new Response("OK");
      }
      const bytes = await tg.downloadFile(f.result.file_path), fname = (msg.document.file_name || "").toLowerCase();
      const parsed = fname.endsWith(".xlsx") ? await extractNumbersFromXlsx(bytes) : extractNumbersFromText(new TextDecoder().decode(bytes));
      await processUploadedNumbers(db, tg, chatId, uid, u, walletConfig, platforms, pa, parsed, ctx);
    } catch (err) {
      await tg.sendMessage(chatId, `❌ <b>Add Numbers Failed:</b> <code>${escapeHtml(err?.message || String(err))}</code>`);
    }
    return new Response("OK");
  }

  if (pa.action === "add_numbers_upload" && text && isAdminUser(uid, env, walletConfig)) {
    try {
      const parsed = extractNumbersFromText(text);
      await processUploadedNumbers(db, tg, chatId, uid, u, walletConfig, platforms, pa, parsed, ctx);
    } catch (err) {
      await tg.sendMessage(chatId, `❌ <b>Add Numbers Failed:</b> <code>${escapeHtml(err?.message || String(err))}</code>`);
    }
  } else if (pa.action === "adm_extra_add" && isAdminUser(uid, env, walletConfig)) {
    walletConfig = await db.getFreshWalletConfig();
    const parts = text.split(/[,\r\n]+/).map((s) => s.trim()).filter(Boolean);
    const added = [];
    for (const p of parts) {
      const clean = addCountryExtraConfig(walletConfig, pa.countryBase, p);
      if (clean) added.push(clean);
    }
    if (!added.length) {
      await tg.sendMessage(chatId, "❌ সঠিক Extra নাম লিখুন (যেমন <code>High</code>) বা /cancel দিন।");
      return new Response("OK");
    }
    await db.saveWalletConfig(walletConfig);
    if (pa.mode === "add_numbers" && pa.service && added.length === 1) {
      const finalCountry = makeCountryProviderKey(pa.countryBase, added[0]);
      u.pending_action = { action: "add_numbers_upload", service: pa.service, provider: "", country: finalCountry };
      u.add_num_ctx = { ...(u.add_num_ctx || {}), countryBase: pa.countryBase, extraList: getCountryExtrasList(walletConfig, pa.countryBase) };
      await db.saveUser(uid, u);
      await sendAddNumbersUploadPrompt(tg, chatId, walletConfig, pa.service, finalCountry, "", true, `✅ Extra <b>${escapeHtml(added[0])}</b> সেভ করা হয়েছে!`);
    } else if (pa.mode === "add_numbers" && pa.service) {
      u.pending_action = null;
      const view = buildCountryExtraPickerView(pa.service, pa.provider || "", pa.countryBase, walletConfig, false);
      u.add_num_ctx = { ...(u.add_num_ctx || {}), countryBase: pa.countryBase, extraList: view.extras, extraRemoveMode: false };
      await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Saved <b>${added.length}</b> Extras!\n\n${view.text}`, { reply_markup: view.kb });
    } else {
      u.pending_action = null;
      const view = buildManageCountryExtrasView(pa.countryBase, walletConfig);
      u.add_num_ctx = { ...(u.add_num_ctx || {}), mode: "manage_extras", countryBase: pa.countryBase, extraList: view.extras };
      await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Saved Extra(s): <b>${added.map(escapeHtml).join(", ")}</b>\n\n${view.text}`, { reply_markup: view.kb });
    }
  } else if (pa.action === "adm_add_country" && isAdminUser(uid, env, walletConfig)) {
    const { code, name, iconId } = parseTypedCountryInput(text, msg.entities);
    if (!code) { await tg.sendMessage(chatId, "❌ Invalid country name or code. Try again or /cancel."); return new Response("OK"); }
    upsertCustomCountryConfig(walletConfig, code, name, iconId);
    if (!Array.isArray(walletConfig.selected_add_countries)) walletConfig.selected_add_countries = [];
    if (!walletConfig.selected_add_countries.map(String).includes(String(code))) walletConfig.selected_add_countries.push(String(code));
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminManageCountriesView(walletConfig);
    await tg.sendMessage(chatId, `✅ Saved & added country: <b>${escapeHtml(name)}</b>\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_add_cty_type" && isAdminUser(uid, env, walletConfig)) {
    const qRaw = text.trim();
    if (!qRaw) { await tg.sendMessage(chatId, "❌ Country name বা code লিখুন অথবা /cancel দিন।"); return new Response("OK"); }
    const worldCatalog = getWorldCountriesCatalog(walletConfig);
    const matches = qRaw.includes("|") ? [] : searchAddCountries(worldCatalog, qRaw);
    const items = matches.map((m) => ({ code: m.code, display: m.display, isCustom: false }));
    if (qRaw.includes("|") || !items.length) {
      const parsed = parseTypedCountryInput(qRaw, msg.entities);
      if (parsed.code) {
        const suf = /^\d+$/.test(parsed.code) ? ` (+${parsed.code})` : "";
        const disp = /[^\x00-\x7F]/.test(parsed.name) ? `${parsed.name}${suf}` : `🌍 ${parsed.name}${suf}`;
        if (!items.some((x) => x.code === parsed.code)) {
          items.unshift({ code: parsed.code, display: disp, isCustom: !BASE_WORLD_CODES.has(parsed.code), customName: parsed.name, iconId: parsed.iconId });
        }
      }
    }
    if (!items.length) {
      await tg.sendMessage(chatId, "❌ Invalid country name or code. Try again or /cancel.");
      return new Response("OK");
    }
    u.pending_action = null;
    u.add_num_ctx = { mode: "typed", svc: pa.service, prov: pa.provider || "", codes: items.map((x) => x.code), typedItems: items, searchQuery: qRaw };
    await db.saveUser(uid, u);
    const view = buildTypedCountryResultView(pa.service, qRaw, items, walletConfig);
    await tg.sendMessage(chatId, view.text, { reply_markup: view.kb });
  } else if (pa.action === "adm_world_search" && isAdminUser(uid, env, walletConfig)) {
    const qRaw = text.trim();
    if (!qRaw) { await tg.sendMessage(chatId, "❌ দেশ খুঁজতে নাম বা কোড লিখুন অথবা /cancel দিন।"); return new Response("OK"); }
    const worldCatalog = getWorldCountriesCatalog(walletConfig);
    const matches = searchAddCountries(worldCatalog, qRaw);
    const mode = pa.mode === "manage" ? "manage" : "add";
    if (!matches.length) {
      await tg.sendMessage(chatId, `⚠️ "<b>${escapeHtml(qRaw)}</b>" নামে কোনো দেশ পাওয়া যায়নি। আবার লিখুন অথবা <b>World List</b> দেখুন:`, { reply_markup: ikb([[btn("🌍 All World Countries", { callback_data: mode === "manage" ? "adm_mgr_world|0" : "adm_add_world|0", style: "primary" })]]) });
      return new Response("OK");
    }
    u.pending_action = null;
    const view = buildWorldCountriesPickerView(mode, pa.service || "", pa.provider || "", matches, 0, walletConfig, "", qRaw);
    u.add_num_ctx = { mode, svc: pa.service || "", prov: pa.provider || "", codes: view.codes, worldPage: 0, searchQuery: qRaw, typedItems: null };
    await db.saveUser(uid, u);
    await tg.sendMessage(chatId, view.text, { reply_markup: view.kb });
  } else if (pa.action === "adm_edit_cty" && isAdminUser(uid, env, walletConfig)) {
    const newName = text.trim();
    if (!newName) { await tg.sendMessage(chatId, "❌ Send a valid name or /cancel."); return new Response("OK"); }
    const iconId = (msg.entities || []).find((e) => e.type === "custom_emoji")?.custom_emoji_id || "";
    if (!Array.isArray(walletConfig.custom_countries)) walletConfig.custom_countries = [];
    const existingC = walletConfig.custom_countries.find((c) => String(c.code) === String(pa.code));
    if (existingC) { existingC.name = newName; if (iconId) existingC.icon_id = iconId; else delete existingC.icon_id; }
    else walletConfig.custom_countries.push({ code: String(pa.code), name: newName, ...(iconId ? { icon_id: iconId } : {}) });
    COUNTRY_MAP[String(pa.code)] = newName;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Updated country name to <b>${escapeHtml(newName)}</b>!`, { reply_markup: ikb([[btn("🌍 Saved Countries", { callback_data: "adm_countries_menu" })]]) });
  } else if (pa.action === "live_support") {
    const fwd = await tg.sendMessage(adminId, `📩 <b>Support</b> from ${escapeHtml(u.name)} (<code>${uid}</code>):\n\n${escapeHtml(text || "[Media]")}`);
    if (fwd.ok) await db.setSupportMap(fwd.result.message_id, uid);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, "✅ Sent to Admin!");
  } else if (pa.action === "set_wallet") {
    const acc = text.trim();
    if (!acc) { await tg.sendMessage(chatId, "❌ Invalid wallet number/address. Try again or /cancel:"); return new Response("OK"); }
    if (!u.wallets) u.wallets = {};
    u.wallets[pa.method] = acc;
    if (pa.next_withdraw && walletConfig.withdraw_enabled !== false) {
      const cur = getUserCurrency(u, walletConfig);
      u.pending_action = { action: "withdraw_amount", method: pa.method, currency: cur };
      await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Saved <b>${escapeHtml(pa.method)}</b>: <code>${escapeHtml(acc)}</code>`);
      await sendWithdrawAmountPrompt(tg, chatId, null, u, pa.method, walletConfig, false);
    } else {
      u.pending_action = null;
      await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Saved <b>${escapeHtml(pa.method)}</b>: <code>${escapeHtml(acc)}</code>`, { reply_markup: ikb([[btn("💸 Withdraw Now", { callback_data: `wd_method|${pa.method}`, style: "success" }), btn("💰 Back to Wallet", { callback_data: "wallet_back", style: "primary" })]]) });
    }
  } else if (pa.action === "withdraw_amount") {
    const cleanedAmt = String(text || "").replace(/,/g, "");
    const amtMatch = /^\s*(?:৳|bdt|tk|\$|usd)?\s*([\d]+(?:\.\d+)?)\s*(?:৳|bdt|tk|taka|টাকা|\$|usd)?\s*$/i.exec(cleanedAmt);
    const rawAmt = amtMatch ? parseFloat(amtMatch[1]) : NaN;
    await withKeyLock(`user:${uid}`, async () => {
      const freshU = await db.getFreshUser(uid);
      if (freshU) {
        const cur = getUserCurrency(freshU, walletConfig) || pa.currency;
        await submitWithdrawalRequest(db, tg, env, chatId, uid, freshU, pa.method, rawAmt, cur, walletConfig, null);
      }
    });
  } else if (pa.action === "adm_set_rate" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text);
    if (!isNaN(val) && val >= 0) {
      if (!walletConfig.service_rates[pa.service]) walletConfig.service_rates[pa.service] = { global: val, country: {} };
      else walletConfig.service_rates[pa.service].global = val;
      await db.saveWalletConfig(walletConfig);
      u.pending_action = null; await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Global Rate for <b>${escapeHtml(pa.service)}</b> set to ৳${val.toFixed(2)}`, { reply_markup: ikb([[btn("💵 Service Rate Menu", { callback_data: `adm_rate_svc|${pa.service}`, style: "primary" })]]) });
    } else {
      await tg.sendMessage(chatId, "❌ Invalid rate. Enter a valid number (e.g. <code>0.50</code>) or /cancel.");
    }
  } else if (pa.action === "adm_rate_type_cty" && isAdminUser(uid, env, walletConfig)) {
    const qRaw = text.trim();
    const worldCatalog = getWorldCountriesCatalog(walletConfig);
    const matches = qRaw.includes("|") ? [] : searchAddCountries(worldCatalog, qRaw);
    let cKey = matches[0]?.code || "";
    if (!cKey) {
      const parsed = parseTypedCountryInput(qRaw, msg.entities);
      if (parsed.code) cKey = parsed.code;
    }
    if (!cKey) {
      await tg.sendMessage(chatId, "❌ দেশটি খুঁজে পাওয়া যায়নি। দেশের নাম বা কোড লিখুন (যেমন <code>Italy</code> বা <code>39</code> বা <code>39#High</code>) অথবা /cancel দিন।");
      return new Response("OK");
    }
    const info = getCountryRateInfo(walletConfig, pa.service, cKey);
    u.pending_action = { action: "adm_set_cty_rate", service: pa.service, country: cKey, provider: "", returnToUpload: false };
    await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `💰 <b>Set Country Rate</b>\n• <b>Service:</b> ${escapeHtml(pa.service)}\n• <b>Country:</b> ${escapeHtml(getCountryButtonLabel(cKey))}\n• <b>Current:</b> <code>৳${info.rate.toFixed(2)} BDT</code>\n\nনতুন রেট (৳ BDT) লিখুন অথবা ডিফল্টে ফিরতে <code>reset</code> লিখুন:\nSend /cancel to abort.`);
  } else if (pa.action === "adm_set_cty_rate" && isAdminUser(uid, env, walletConfig)) {
    const svc = pa.service || "", ccode = pa.country || "";
    if (!svc || !ccode) { u.pending_action = null; await db.saveUser(uid, u); return new Response("OK"); }
    const low = text.trim().toLowerCase();
    const isReset = low === "reset" || low === "default";
    const val = parseFloat(text);
    if (!isReset && (isNaN(val) || val < 0)) {
      await tg.sendMessage(chatId, "❌ সঠিক রেট লিখুন (যেমন <code>1.20</code> বা <code>0.75</code>), অথবা <code>reset</code> / /cancel দিন।");
      return new Response("OK");
    }
    if (!walletConfig.service_rates) walletConfig.service_rates = {};
    if (!walletConfig.service_rates[svc]) walletConfig.service_rates[svc] = { global: 0.5, country: {} };
    if (!walletConfig.service_rates[svc].country || typeof walletConfig.service_rates[svc].country !== "object") walletConfig.service_rates[svc].country = {};
    const cClean = String(ccode).trim().replace(/^\+/, "");
    if (isReset) {
      delete walletConfig.service_rates[svc].country[ccode];
      delete walletConfig.service_rates[svc].country[cClean];
    } else {
      walletConfig.service_rates[svc].country[cClean] = val;
    }
    await db.saveWalletConfig(walletConfig);
    const cLabel = getCountryButtonLabel(ccode);
    const note = isReset
      ? `✅ <b>${escapeHtml(svc)} [${escapeHtml(cLabel)}]</b>-এর কাস্টম রেট রিসেট হয়ে সার্ভিস ডিফল্ট (<code>৳${Number(walletConfig.service_rates[svc].global ?? 0.5).toFixed(2)}</code>) হয়েছে!`
      : `✅ <b>${escapeHtml(svc)} [${escapeHtml(cLabel)}]</b>-এর রিওয়ার্ড রেট <b>৳${val.toFixed(2)} BDT</b> সেট হয়েছে!`;
    if (pa.returnToUpload) {
      u.pending_action = { action: "add_numbers_upload", service: svc, provider: pa.provider || "", country: ccode };
      await db.saveUser(uid, u);
      await sendAddNumbersUploadPrompt(tg, chatId, walletConfig, svc, ccode, pa.provider || "", Boolean(u.add_num_ctx?.countryBase), note);
    } else {
      u.pending_action = null;
      await db.saveUser(uid, u);
      const view = buildServiceRateDetailView(svc, walletConfig, platforms);
      await tg.sendMessage(chatId, `${note}\n\n${view.text}`, { reply_markup: view.kb });
    }
  } else if (pa.action === "adm_set_ref_pct" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text);
    if (isNaN(val) || val < 0 || val > 100) {
      await tg.sendMessage(chatId, "❌ Invalid percentage. Enter a number between <code>0</code> and <code>100</code> (or /cancel).");
      return new Response("OK");
    }
    walletConfig.referral_percent = val;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Referral Commission updated to <b>${val}%</b>!`, { reply_markup: ikb([[btn("🎁 Reward Management", { callback_data: "adm_reward_menu" })]]) });
  } else if (pa.action === "adm_bonus_edit_otp" && isAdminUser(uid, env, walletConfig)) {
    const cfg = getClaimBonusConfig(walletConfig);
    const idx = Math.max(0, Math.min(cfg.tiers.length - 1, Number(pa.tier_idx || 0)));
    const reqOtps = parseInt(text.trim(), 10);
    if (isNaN(reqOtps) || reqOtps < 1) {
      await tg.sendMessage(chatId, "❌ Invalid number. Enter OTP count (e.g. <code>200</code>) or /cancel.");
      return new Response("OK");
    }
    cfg.tiers[idx].required_otps = reqOtps;
    await saveClaimBonusConfig(db, walletConfig, cfg);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminBonusTierDetailView(walletConfig, idx);
    await tg.sendMessage(chatId, `✅ Target ${idx + 1} Required OTPs updated to <b>${reqOtps}</b>!\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_bonus_edit_bdt" && isAdminUser(uid, env, walletConfig)) {
    const cfg = getClaimBonusConfig(walletConfig);
    const idx = Math.max(0, Math.min(cfg.tiers.length - 1, Number(pa.tier_idx || 0)));
    const rewardBdt = parseFloat(text.trim());
    if (isNaN(rewardBdt) || rewardBdt < 0) {
      await tg.sendMessage(chatId, "❌ Invalid amount. Enter BDT amount (e.g. <code>6</code>) or /cancel.");
      return new Response("OK");
    }
    cfg.tiers[idx].reward_bdt = rewardBdt;
    await saveClaimBonusConfig(db, walletConfig, cfg);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminBonusTierDetailView(walletConfig, idx);
    await tg.sendMessage(chatId, `✅ Target ${idx + 1} Bonus updated to <b>৳${rewardBdt.toFixed(2)} BDT</b>!\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_bonus_edit_tier" && isAdminUser(uid, env, walletConfig)) {
    const cfg = getClaimBonusConfig(walletConfig);
    const parts = text.trim().split(/[\s|,]+/).filter(Boolean);
    const reqOtps = parseInt(parts[0], 10);
    const idx = Math.max(0, Math.min(cfg.tiers.length - 1, Number(pa.tier_idx || 0)));
    const rewardBdt = parts.length >= 2 ? parseFloat(parts[1]) : Number(cfg.tiers[idx]?.reward_bdt ?? 0);
    if (isNaN(reqOtps) || reqOtps < 1 || isNaN(rewardBdt) || rewardBdt < 0) {
      await tg.sendMessage(chatId, "❌ Invalid format. Send <code>OTPs Bonus</code> (e.g. <code>200 6</code>) or only <code>OTPs</code> (e.g. <code>200</code>), or /cancel.");
      return new Response("OK");
    }
    cfg.tiers[idx] = { required_otps: reqOtps, reward_bdt: rewardBdt };
    await saveClaimBonusConfig(db, walletConfig, cfg);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminBonusTierDetailView(walletConfig, idx);
    await tg.sendMessage(chatId, `✅ Updated <b>Target ${idx + 1}</b>: <b>${reqOtps} OTPs → ৳${rewardBdt.toFixed(2)} BDT</b>!\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_bonus_bulk_edit" && isAdminUser(uid, env, walletConfig)) {
    const lines = text.trim().split(/[\r\n,]+/).map((l) => l.trim()).filter(Boolean).slice(0, 100);
    const parsed = [];
    for (const line of lines) {
      const p = line.split(/[\s|/:=-]+/).filter(Boolean);
      const o = parseInt(p[0], 10), r = parseFloat(p[1]);
      if (isNaN(o) || o < 1 || isNaN(r) || r < 0) {
        await tg.sendMessage(chatId, `❌ Invalid line: <code>${escapeHtml(line)}</code>\n\nপ্রতিটি লাইনে <code>OTPs Bonus</code> দিন (যেমন <code>200 6</code>), বা /cancel দিন।`);
        return new Response("OK");
      }
      parsed.push({ required_otps: o, reward_bdt: r });
    }
    if (!parsed.length) {
      await tg.sendMessage(chatId, "❌ কমপক্ষে ১টি পিরিয়ড দিন (যেমন <code>200 6</code>) বা /cancel।");
      return new Response("OK");
    }
    const cfg = getClaimBonusConfig(walletConfig);
    cfg.tiers = parsed;
    await saveClaimBonusConfig(db, walletConfig, cfg);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminBonusSettingsView(walletConfig);
    await tg.sendMessage(chatId, `✅ Saved <b>${parsed.length} Bonus Periods</b>!\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_bonus_add_tier" && isAdminUser(uid, env, walletConfig)) {
    const cfg = getClaimBonusConfig(walletConfig);
    if (cfg.tiers.length >= 100) {
      u.pending_action = null; await db.saveUser(uid, u);
      await tg.sendMessage(chatId, "⚠️ Maximum 100 bonus periods allowed.");
      return new Response("OK");
    }
    const parts = text.trim().split(/[\s|,]+/).filter(Boolean);
    const reqOtps = parseInt(parts[0], 10);
    const rewardBdt = parts.length >= 2 ? parseFloat(parts[1]) : 0;
    if (isNaN(reqOtps) || reqOtps < 1 || isNaN(rewardBdt) || rewardBdt < 0) {
      await tg.sendMessage(chatId, "❌ Invalid format. Send: <code>OTPs Reward</code> (e.g. <code>4000 40</code>) or /cancel.");
      return new Response("OK");
    }
    cfg.tiers.push({ required_otps: reqOtps, reward_bdt: rewardBdt });
    await saveClaimBonusConfig(db, walletConfig, cfg);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = adminBonusSettingsView(walletConfig);
    await tg.sendMessage(chatId, `✅ Added <b>Target ${cfg.tiers.length}</b>: <b>${reqOtps} OTPs → ৳${rewardBdt.toFixed(2)} BDT</b>!\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_set_hold_time" && isAdminUser(uid, env, walletConfig)) {
    const val = parseInt(text.trim(), 10);
    if (isNaN(val) || val < 1 || val > 1440) {
      await tg.sendMessage(chatId, "❌ Invalid minutes. Enter a number between <code>1</code> and <code>1440</code> (or /cancel).");
      return new Response("OK");
    }
    walletConfig.number_hold_minutes = val;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Number Hold Time updated to <b>${val} minute(s)</b>!`, { reply_markup: ikb([[btn("📱 Numbers Management", { callback_data: "adm_menu_numbers" })]]) });
  } else if (pa.action === "adm_set_num_limit" && isAdminUser(uid, env, walletConfig)) {
    const val = parseInt(text.trim(), 10);
    if (isNaN(val) || val < 1 || val > 20) {
      await tg.sendMessage(chatId, "❌ Invalid count. Enter a number between <code>1</code> and <code>20</code> (e.g. <code>1</code>, <code>2</code> or <code>3</code>), or /cancel.");
      return new Response("OK");
    }
    walletConfig.default_number_limit = val;
    walletConfig.num_limit_explicit = true;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Numbers Per Click updated to <b>${val} number(s)</b>!\n\nএখন থেকে ইউজার গেট নাম্বারে ক্লিক করলে একসাথে <b>${val}টি নাম্বার</b> পাবে।`, { reply_markup: ikb([[btn("🔢 Numbers / Click", { callback_data: "adm_num_limit_menu", style: "primary" }), btn("📱 Numbers Management", { callback_data: "adm_menu_numbers" })]]) });
  } else if (pa.action === "adm_set_min_wd" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text);
    if (isNaN(val) || val < 0) { await tg.sendMessage(chatId, "❌ Invalid amount. Enter a valid number (e.g. <code>50</code>) or /cancel."); return new Response("OK"); }
    if (!walletConfig.withdraw_methods) walletConfig.withdraw_methods = {};
    if (pa.method === "ALL") {
      walletConfig.min_withdraw = val;
      if (!walletConfig.manual_withdraw) walletConfig.manual_withdraw = { enabled: true, min_amount: val, instructions: "" };
      else walletConfig.manual_withdraw.min_amount = val;
      for (const k of Object.keys(walletConfig.withdraw_methods)) {
        walletConfig.withdraw_methods[k].min_withdraw = val;
      }
    } else {
      if (!walletConfig.withdraw_methods[pa.method]) walletConfig.withdraw_methods[pa.method] = { min_withdraw: val, emoji_id: "" };
      else walletConfig.withdraw_methods[pa.method].min_withdraw = val;
    }
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const label = pa.method === "ALL" ? "ALL Withdraw Methods" : pa.method;
    await tg.sendMessage(chatId, `✅ Minimum withdraw for <b>${escapeHtml(label)}</b> saved to <b>৳${val.toFixed(2)} BDT</b>!`, { reply_markup: ikb([[btn("💳 Min Withdraw Settings", { callback_data: "adm_min_withdraw_menu" })], [btn("🔙 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]) });
  } else if (pa.action === "adm_set_usd_rate" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text.trim());
    if (isNaN(val) || val <= 0 || val > 10000) {
      await tg.sendMessage(chatId, "❌ Invalid rate! Enter a positive number for ৳ per $1 USD (e.g. <code>128</code>) or /cancel.");
      return new Response("OK");
    }
    walletConfig.usd_to_bdt_rate = Number(val.toFixed(2));
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ USD exchange rate updated to <b>$1 USD = ৳${walletConfig.usd_to_bdt_rate.toFixed(2)} BDT</b>!`, { reply_markup: ikb([[btn("💰 Wallet & Withdraw", { callback_data: "adm_menu_wallet" })], [btn("🔙 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]) });
  } else if (pa.action === "bulk_custom_qty") {
    const qty = parseInt(text.trim(), 10);
    const limit = Math.floor(Number(u.bulk_limit || 0));
    if (isNaN(qty) || qty < 1 || qty > limit) {
      await tg.sendMessage(chatId, `❌ Invalid number! Enter a number between <b>1</b> and <b>${limit}</b> (or /cancel):`);
      return new Response("OK");
    }
    u.pending_action = null;
    await db.saveUser(uid, u);
    await deliverBulkNumbersToUser(db, tg, chatId, uid, pa.service, pa.country, qty, walletConfig, platforms, ctx);
  } else if (pa.action === "bulk_req_submit") {
    const note = text.trim();
    const numMatch = note.match(/\d+/);
    const parsedQty = numMatch ? Math.min(5000, Math.max(0, parseInt(numMatch[0], 10))) : 0;
    const reqObj = {
      id: `BR${nowTs()}${Math.floor(Math.random() * 900 + 100)}`,
      user_id: String(uid),
      name: u.name || "",
      username: u.username || "",
      note,
      req_qty: parsedQty,
      status: "pending",
      ts: nowTs(),
    };
    const reqs = await db.getBulkRequests();
    const filtered = reqs.filter((x) => !(String(x.user_id) === String(uid) && x.status === "pending"));
    filtered.unshift(reqObj);
    await db.saveBulkRequests(filtered.slice(0, 100));
    u.pending_action = null;
    await db.saveUser(uid, u);
    const defLim = Number(walletConfig.bulk_default_limit || 30);
    const qBtn = parsedQty > 0
      ? btn(`⚡ Quick Approve (${parsedQty})`, { callback_data: `adm_bulk_req_quick|${reqObj.id}|${parsedQty}`, style: "success" })
      : btn(`⚡ Quick Approve (${defLim})`, { callback_data: `adm_bulk_req_quick|${reqObj.id}|${defLim}`, style: "success" });
    const admKb = ikb([
      [qBtn, btn("✏️ Custom Limit", { callback_data: `adm_bulk_req_approve|${reqObj.id}`, style: "primary" })],
      [btn("💬 Chat User", { callback_data: `adm_bulk_chat|${uid}`, style: "primary" }), btn("👤 View User", { callback_data: `adm_view_user|${uid}` })],
      [btn("❌ Reject", { callback_data: `adm_bulk_req_reject|${reqObj.id}`, style: "danger" }), btn("🗑️ Delete", { callback_data: `adm_bulk_req_del|${reqObj.id}`, style: "danger" })],
    ]);
    await tg.sendMessage(adminId, `🔔 <b>New Bulk Number Request!</b>\n\n🆔 <b>Request ID:</b> <code>${reqObj.id}</code>\n👤 <b>User:</b> ${escapeHtml(u.name || uid)} (<code>${uid}</code>)${u.username ? ` @${escapeHtml(u.username)}` : ""}\n📝 <b>Message:</b> ${escapeHtml(note)}`, { reply_markup: admKb }).catch(() => {});
    await tg.sendMessage(chatId, "✅ আপনার <b>Bulk Number</b> রিকোয়েস্ট অ্যাডমিনের কাছে পাঠানো হয়েছে!\n\nঅ্যাডমিন অ্যাপ্রুভ করলে আপনি সাথে সাথে নোটিফিকেশন পাবেন।");
  } else if (pa.action === "adm_bulk_chat_msg" && isAdminUser(uid, env, walletConfig)) {
    const tUid = pa.target_uid;
    u.pending_action = null;
    await db.saveUser(uid, u);
    const sent = await tg.sendMessage(tUid, `💬 <b>Admin Message:</b>\n\n${escapeHtml(text)}`, {
      reply_markup: ikb([[btn("💬 Reply to Admin", { callback_data: "start_live_support", style: "success" })]]),
    });
    if (sent.ok) {
      await tg.sendMessage(chatId, `✅ Message sent to <code>${tUid}</code>!`, {
        reply_markup: ikb([[btn("💬 Send Another", { callback_data: `adm_bulk_chat|${tUid}`, style: "primary" }), btn("📩 Pending Requests", { callback_data: "adm_bulk_requests" })]]),
      });
    } else {
      await tg.sendMessage(chatId, `❌ Failed to send message to <code>${tUid}</code>.`);
    }
  } else if (pa.action === "adm_bulk_default_limit" && isAdminUser(uid, env, walletConfig)) {
    const parts = text.trim().split(/[\s|,]+/).filter(Boolean);
    const val = parseInt(parts[0], 10);
    const hasCd = parts.length >= 2 && !isNaN(parseInt(parts[1], 10));
    const cdVal = hasCd ? Math.max(0, Math.min(1440, parseInt(parts[1], 10))) : null;
    if (isNaN(val) || val < 1 || val > 5000) {
      await tg.sendMessage(chatId, "❌ Invalid format. Enter <code>30</code> or <code>30 10</code> (limit + minutes) or /cancel.");
      return new Response("OK");
    }
    walletConfig.bulk_default_limit = val;
    if (cdVal !== null) walletConfig.bulk_default_cooldown_mins = cdVal;
    const finalDefCd = Math.max(0, Number(walletConfig.bulk_default_cooldown_mins || 0));
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Default Bulk Number settings updated!\n📦 <b>Default Limit:</b> <b>${val}</b> numbers\n⏱️ <b>Default Cooldown:</b> <b>${finalDefCd > 0 ? `${finalDefCd} min(s)` : "None (0m)"}</b>`, { reply_markup: ikb([[btn("🟢 Back to Bulk Manage", { callback_data: "adm_bulk_settings_menu" })]]) });
  } else if (pa.action === "adm_bulk_req_text" && isAdminUser(uid, env, walletConfig)) {
    walletConfig.bulk_request_prompt = text.trim().toLowerCase() === "reset" ? "" : text.trim();
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, walletConfig.bulk_request_prompt ? `✅ Bulk Request prompt text updated!` : `✅ Bulk Request prompt text reset to default!`, { reply_markup: ikb([[btn("🟢 Back to Bulk Manage", { callback_data: "adm_bulk_settings_menu" })]]) });
  } else if (pa.action === "adm_set_bulk_limit" && isAdminUser(uid, env, walletConfig)) {
    const parts = text.trim().split(/[\s|,]+/).filter(Boolean);
    const val = parseInt(parts[0], 10);
    const hasCd = parts.length >= 2 && !isNaN(parseInt(parts[1], 10));
    const cdVal = hasCd ? Math.max(0, Math.min(1440, parseInt(parts[1], 10))) : null;
    if (isNaN(val) || val < 1 || val > 5000) {
      await tg.sendMessage(chatId, "❌ Invalid limit. Enter <code>30</code> or <code>30 10</code> (limit + minutes), or /cancel.");
      return new Response("OK");
    }
    const tu = await db.getUser(pa.target_uid);
    u.pending_action = null;
    await db.saveUser(uid, u);
    if (!tu) { await tg.sendMessage(chatId, "❌ User not found."); return new Response("OK"); }
    tu.bulk_enabled = true;
    tu.bulk_limit = val;
    if (cdVal !== null) tu.bulk_cooldown_mins = cdVal;
    const finalCd = Math.max(0, Number(tu.bulk_cooldown_mins || 0));
    await db.saveUser(tu.uid, tu);
    if (pa.req_id) {
      const reqs = await db.getBulkRequests();
      const req = reqs.find((x) => x.id === pa.req_id);
      if (req) { req.status = "approved"; req.approved_limit = val; await db.saveBulkRequests(reqs); }
    }
    const cdLineUser = finalCd > 0 ? `\n⏱️ <b>Cooldown:</b> প্রতি ${finalCd} মিনিট পরপর` : "";
    await tg.sendMessage(tu.uid, `🎉 <b>Bulk Number Access Approved!</b>\n\nঅ্যাডমিন আপনার অ্যাকাউন্টে <b>Bulk Number</b> পারমিশন চালু করে দিয়েছেন।\n📦 <b>Max Batch Limit:</b> ${val} numbers${cdLineUser}\n\nএখন <b>Get Number → 🟢 Bulk Number</b> থেকে নাম্বার নিতে পারবেন!`).catch(() => {});
    await tg.sendMessage(chatId, `✅ Bulk Number enabled for <code>${tu.uid}</code> (${escapeHtml(tu.name)})!\n📦 <b>Limit:</b> ${val} numbers\n⏱️ <b>Cooldown:</b> ${finalCd > 0 ? `${finalCd} min(s)` : "None (0m)"}`, {
      reply_markup: ikb([[btn("👤 View User", { callback_data: `adm_view_user|${tu.uid}` }), btn("🟢 Bulk Manage", { callback_data: "adm_bulk_settings_menu" })]]),
    });
  } else if (pa.action === "adm_set_bulk_cd" && isAdminUser(uid, env, walletConfig)) {
    const cdVal = parseInt(text.trim(), 10);
    if (isNaN(cdVal) || cdVal < 0 || cdVal > 1440) {
      await tg.sendMessage(chatId, "❌ Invalid minutes. Enter a number between <code>0</code> and <code>1440</code> (or /cancel).");
      return new Response("OK");
    }
    const tu = await db.getUser(pa.target_uid);
    u.pending_action = null;
    await db.saveUser(uid, u);
    if (!tu) { await tg.sendMessage(chatId, "❌ User not found."); return new Response("OK"); }
    tu.bulk_cooldown_mins = cdVal;
    await db.saveUser(tu.uid, tu);
    await tg.sendMessage(chatId, `✅ Bulk Cooldown for <code>${tu.uid}</code> set to <b>${cdVal > 0 ? `${cdVal} minute(s)` : "None (0m)"}</b>!`, {
      reply_markup: ikb([[btn("🟢 Bulk Settings", { callback_data: `adm_user_bulk|${tu.uid}` }), btn("👤 View User", { callback_data: `adm_view_user|${tu.uid}` })]]),
    });
  } else if (pa.action === "adm_search_user" && isAdminUser(uid, env, walletConfig)) {
    const found = await db.findUsers(text); u.pending_action = null; await db.saveUser(uid, u);
    if (!found.length) await tg.sendMessage(chatId, "❌ No matching user found.");
    else {
      const tu = found[0], stTxt = tu.banned ? "🚫 <b>BANNED</b>" : "🟢 <b>Active</b>";
      const kb = ikb([
        [btn("➕ Add Balance", { callback_data: `adm_user_bal|add|${tu.uid}`, style: "success" })],
        [btn("➖ Deduct Balance", { callback_data: `adm_user_bal|sub|${tu.uid}`, style: "primary" })],
        [btn("🎁 Set Custom Reward (VIP)", { callback_data: `adm_user_reward|${tu.uid}`, style: "primary" })],
        [btn(tu.bulk_enabled ? `🟢 Bulk: ON (Limit ${tu.bulk_limit || 0}${tu.bulk_cooldown_mins ? ` / ${tu.bulk_cooldown_mins}m` : ""})` : "🔒 Enable Bulk & Set Limit", { callback_data: `adm_user_bulk|${tu.uid}`, style: tu.bulk_enabled ? "success" : "primary" })],
        [btn("🔄 Reset Balance to ৳0", { callback_data: `adm_user_zero_confirm|${tu.uid}`, style: "danger" })],
        [btn(tu.banned ? "✅ Unban User" : "🚫 Ban User", { callback_data: `adm_user_ban_confirm|${tu.uid}`, style: tu.banned ? "success" : "danger" })],
      ]);
      await tg.sendMessage(chatId, `<blockquote>👤 <b>User Found</b>\n\n🆔 <b>ID:</b> <code>${tu.uid}</code>\n📛 <b>Name:</b> ${escapeHtml(tu.name)}\n🔗 <b>Username:</b> ${tu.username ? "@" + escapeHtml(tu.username) : "N/A"}\n💰 <b>Balance:</b> <b>৳${Number(tu.balance || 0).toFixed(2)} BDT</b>\n📌 <b>Status:</b> ${stTxt}</blockquote>`, { reply_markup: kb });
    }
  } else if (pa.action === "adm_lb_set_reward" && isAdminUser(uid, env, walletConfig)) {
    const lb = await db.getLeaderboard();
    let finalRewardText = text;
    if (/^\d+(?:\s+\d+){1,4}$/.test(text.trim())) {
      const nums = text.trim().split(/\s+/);
      const icons = ["🥇 1st", "🥈 2nd", "🥉 3rd", "4️⃣ 4th", "5️⃣ 5th"];
      finalRewardText = nums.map((amt, i) => `${icons[i]}: ৳${amt} BDT`).join("\n");
    }
    lb.settings.reward_text = finalRewardText;
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Updated Leaderboard Reward:\n\n<blockquote>${escapeHtml(finalRewardText)}</blockquote>`, { reply_markup: adminPanelKb(uid, env, walletConfig) });
  } else if (pa.action === "adm_lb_set_pending_text" && isAdminUser(uid, env, walletConfig)) {
    const val = text.trim();
    if (!val) {
      await tg.sendMessage(chatId, "❌ Empty text. Send your custom notice text (or <code>reset</code> / /cancel).");
      return new Response("OK");
    }
    const lb = await db.getLeaderboard();
    const isReset = val.toLowerCase() === "reset";
    lb.settings.pending_text = isReset ? "" : val.slice(0, 220);
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    const shown = isReset ? DEFAULT_LB_PENDING_TEXT : lb.settings.pending_text;
    await tg.sendMessage(chatId, `✅ Leaderboard pending text ${isReset ? "reset to default" : "updated"}!\n\n📊 <i>${escapeHtml(shown)}</i>`, { reply_markup: ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) });
  } else if (pa.action === "adm_lb_set_counting_text" && isAdminUser(uid, env, walletConfig)) {
    const val = text.trim();
    if (!val) {
      await tg.sendMessage(chatId, "❌ Empty text. Send your custom counting text (or <code>reset</code> / /cancel).");
      return new Response("OK");
    }
    const lb = await db.getFreshLeaderboard();
    const isReset = val.toLowerCase() === "reset";
    lb.settings.counting_text = isReset ? "" : val.slice(0, 220);
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    const shown = isReset ? DEFAULT_LB_COUNTING_TEXT : lb.settings.counting_text;
    await tg.sendMessage(chatId, `✅ Bonus counting text ${isReset ? "reset to default" : "updated"}!\n\n⏳ <i>${escapeHtml(shown)}</i>`, { reply_markup: ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) });
  } else if (pa.action === "adm_lb_set_pool" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text.trim());
    if (isNaN(val) || val < 0) {
      await tg.sendMessage(chatId, "❌ Invalid amount. Enter a positive number (e.g. <code>500</code>) or /cancel.");
      return new Response("OK");
    }
    const lb = await db.getFreshLeaderboard();
    const todayKey = new Date((nowTs() + 6 * 3600) * 1000).toISOString().slice(0, 10);
    lb.settings.bonus_pool = val;
    lb.settings.pool_set_day = val > 0 ? todayKey : "";
    lb.settings.pool_source = val > 0 ? "manual" : "auto";
    lb.settings.auto_live_day = "";
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    const poolStatusMsg = val > 0 ? `<b>৳${val.toFixed(2)} BDT</b> (Auto-payout after 12:00 AM BD)` : `<b>Pending</b> — Leaderboard will show <i>${escapeHtml(getLeaderboardConfig(lb).pending_text)}</i>`;
    await tg.sendMessage(chatId, `✅ Today's Leaderboard Bonus Pool updated to ${poolStatusMsg}!`, { reply_markup: ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) });
  } else if (pa.action === "adm_lb_set_pcts" && isAdminUser(uid, env, walletConfig)) {
    const nums = text.trim().split(/[\s,/%]+/).filter(Boolean).map((n) => parseFloat(n));
    if (nums.length !== 5 || nums.some((n) => isNaN(n) || n < 0 || n > 100)) {
      await tg.sendMessage(chatId, "❌ Enter exactly <b>5 percentages</b> separated by space (e.g. <code>40 30 20 6 4</code>), or /cancel.");
      return new Response("OK");
    }
    const lb = await db.getLeaderboard();
    lb.settings.rank_percents = nums;
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    const pool = Number(lb.settings.bonus_pool ?? 500);
    const preview = nums.map((p, i) => `• Top #${i + 1}: <b>${p}%</b> (৳${((pool * p) / 100).toFixed(2)})`).join("\n");
    await tg.sendMessage(chatId, `✅ Updated Top 5 Percentages!\n\n${preview}`, { reply_markup: ikb([[btn("🏆 Top 5 Bonus %", { callback_data: "adm_lb_pcts_menu", style: "primary" }), btn("🔙 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) });
  } else if (pa.action === "adm_lb_edit_rank_pct" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text.trim());
    if (isNaN(val) || val < 0 || val > 100) {
      await tg.sendMessage(chatId, "❌ Invalid percentage! Enter a number between <code>0</code> and <code>100</code> (or /cancel).");
      return new Response("OK");
    }
    const idx = Math.max(0, Math.min(4, Number(pa.rank_idx || 0)));
    const lb = await db.getFreshLeaderboard();
    const cfg = getLeaderboardConfig(lb);
    const pcts = [...cfg.rank_percents];
    pcts[idx] = Number(val.toFixed(2));
    lb.settings.rank_percents = pcts;
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    const icons = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
    const totalPct = Number(pcts.reduce((s, p) => s + Number(p || 0), 0).toFixed(2));
    await tg.sendMessage(
      chatId,
      `✅ <b>Rank #${idx + 1}</b> updated to <b>${pcts[idx]}%</b>!\n\n${pcts.map((p, i) => `${icons[i]} #${i + 1}: <b>${p}%</b>`).join(" • ")}\n📊 <b>Total:</b> ${totalPct}%`,
      { reply_markup: ikb([[btn("🏆 Top 5 Bonus %", { callback_data: "adm_lb_pcts_menu", style: "primary" }), btn("🔙 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) }
    );
  } else if (pa.action === "adm_set_traffic_speed" && isAdminUser(uid, env, walletConfig)) {
    const val = parseInt(text.trim(), 10);
    if (isNaN(val) || val < 1 || val > 5000) {
      await tg.sendMessage(chatId, "❌ Invalid number. Enter a positive integer (e.g. <code>10</code> or <code>25</code>) or /cancel.");
      return new Response("OK");
    }
    if (pa.field === "window") { const wv = Math.min(1440, val); walletConfig.live_traffic_window = wv; walletConfig.live_traffic_minutes = wv; walletConfig.ts_window_explicit = true; walletConfig.ts_window_60_init = true; }
    else if (pa.field === "fast") {
      walletConfig.live_traffic_fast = Math.max(2, val);
      if (Number(walletConfig.live_traffic_med ?? 3) >= walletConfig.live_traffic_fast) walletConfig.live_traffic_med = Math.max(1, walletConfig.live_traffic_fast - 1);
    } else if (pa.field === "med") {
      const fastMin = Math.max(2, Number(walletConfig.live_traffic_fast ?? 6));
      if (val >= fastMin) {
        await tg.sendMessage(chatId, `❌ Medium must be less than Fast (<b>${fastMin}</b>). Enter a number from <b>1</b> to <b>${fastMin - 1}</b> (or update Fast first).`);
        return new Response("OK");
      }
      walletConfig.live_traffic_med = val;
    }
    await db.saveWalletConfig(walletConfig);
    globalThis._trafficApiCache = null;
    u.pending_action = null; await db.saveUser(uid, u);
    const cfg = getTrafficSpeedConfig(walletConfig);
    await tg.sendMessage(chatId, `✅ <b>Traffic Speed Updated!</b>\n\n• ⏱️ <b>Window:</b> ${cfg.windowMins}m\n• 🟢 <b>Fast:</b> ${cfg.fastMin}+ OTP\n• 🔵 <b>Medium:</b> ${cfg.medMin}${cfg.medMin < cfg.fastMin - 1 ? `–${cfg.fastMin - 1}` : ""} OTP\n• 🟡 <b>Slow:</b> ${cfg.medMin <= 1 ? "—" : (cfg.medMin === 2 ? "1" : `1–${cfg.medMin - 1}`)} OTP`, { reply_markup: ikb([[btn("⚡ Traffic Speed Settings", { callback_data: "adm_traffic_speed_menu", style: "success" })]]) });
  } else if (pa.action === "adm_lb_set_auto_pct" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text.trim());
    if (isNaN(val) || val < 0 || val > 100) {
      await tg.sendMessage(chatId, "❌ Invalid percentage. Enter a number between <code>0</code> and <code>100</code> (e.g. <code>10</code> or <code>20</code>) or /cancel.");
      return new Response("OK");
    }
    const lb = await db.getLeaderboard();
    lb.settings.auto_pool_percent = Number(val.toFixed(2));
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Daily Leaderboard Pool % updated to <b>${lb.settings.auto_pool_percent}%</b> of OTP payouts!`, { reply_markup: ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) });
  } else if (pa.action === "adm_lb_set_min_otp" && isAdminUser(uid, env, walletConfig)) {
    const val = parseInt(text.trim(), 10);
    if (isNaN(val) || val < 0 || val > 100000) {
      await tg.sendMessage(chatId, "❌ Invalid number! Enter an integer from <code>0</code> to <code>100000</code> (e.g. <code>50</code>), or /cancel.");
      return new Response("OK");
    }
    const lb = await db.getFreshLeaderboard();
    lb.settings.min_otps_for_bonus = val;
    await db.saveLeaderboard(lb);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(
      chatId,
      val > 0
        ? `✅ Leaderboard minimum OTP updated to <b>${val} OTPs/day</b>!\n\n🎯 এখন থেকে মিনিমাম <b>${val}টি OTP</b> না হলে লিডারবোর্ডে উঠবে না ও বোনাস পাবে না।`
        : `✅ Leaderboard minimum OTP requirement removed (<b>No Limit</b>).`,
      { reply_markup: ikb([[btn("🎯 Min OTP Settings", { callback_data: "adm_lb_min_otp_menu", style: "primary" }), btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) }
    );
  } else if (pa.action === "adm_lb_set_live_time" && isAdminUser(uid, env, walletConfig)) {
    const norm = parseLiveTime(text.trim());
    if (!norm) {
      await tg.sendMessage(chatId, "❌ Invalid time format! Send like <code>12 PM</code>, <code>12:30 PM</code>, <code>5 PM</code>, or <code>20:00</code> (BD Time), or /cancel.");
      return new Response("OK");
    }
    const { lb, disp, startedNow } = await applyLeaderboardLiveTime(db, walletConfig, norm);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(
      chatId,
      `✅ Daily Auto Live Time updated to <b>${disp} BD</b>!\n\n${!startedNow ? `⏳ এখন ইউজাররা পেন্ডিং মেসেজ দেখবে এবং ঠিক <b>${disp}</b>-এ বোনাস লাইভ হবে।` : `🟢 আজকের বোনাস পুল (${fmtDualCurrency(lb.settings.bonus_pool || 0, "BDT", walletConfig)}) লাইভ হয়েছে।`}`,
      { reply_markup: ikb([[btn("🏆 Leaderboard Manage", { callback_data: "adm_lb_settings_menu" })]]) }
    );
  } else if (pa.action === "adm_u_rate_svc" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text);
    if (isNaN(val) || val < 0) { await tg.sendMessage(chatId, "❌ Invalid rate. Enter a valid number or /cancel."); return new Response("OK"); }
    const tu = await db.getUser(pa.target_uid); u.pending_action = null; await db.saveUser(uid, u);
    if (tu) {
      if (!tu.custom_rates) tu.custom_rates = {};
      tu.custom_rates[pa.service] = val;
      await db.saveUser(tu.uid, tu);
      await tg.sendMessage(chatId, `✅ VIP <b>${escapeHtml(pa.service)}</b> rate for <code>${tu.uid}</code> set to <b>৳${val.toFixed(2)} BDT</b>!`, { reply_markup: ikb([[btn("🎁 Manage User Rewards", { callback_data: `adm_user_reward|${tu.uid}` })]]) });
    }
  } else if (pa.action === "adm_u_rate_global" && isAdminUser(uid, env, walletConfig)) {
    const val = parseFloat(text);
    if (isNaN(val) || val < 0) { await tg.sendMessage(chatId, "❌ Invalid rate. Enter a valid number or /cancel."); return new Response("OK"); }
    const tu = await db.getUser(pa.target_uid); u.pending_action = null; await db.saveUser(uid, u);
    if (tu) {
      tu.custom_global_rate = val;
      await db.saveUser(tu.uid, tu);
      await tg.sendMessage(chatId, `✅ VIP global rate (all services) for <code>${tu.uid}</code> set to <b>৳${val.toFixed(2)} BDT</b>!`, { reply_markup: ikb([[btn("🎁 Manage User Rewards", { callback_data: `adm_user_reward|${tu.uid}` })]]) });
    }
  } else if (pa.action === "adm_user_bal" && isAdminUser(uid, env, walletConfig)) {
    const amt = parseFloat(text);
    if (isNaN(amt) || amt <= 0) { await tg.sendMessage(chatId, "❌ Invalid amount. Enter a positive number or /cancel."); return new Response("OK"); }
    const tu = await db.getUser(pa.target_uid); u.pending_action = null; await db.saveUser(uid, u);
    if (!tu) { await tg.sendMessage(chatId, "❌ User not found."); return new Response("OK"); }
    tu.balance = pa.mode === "add" ? Number(((tu.balance || 0) + amt).toFixed(2)) : Math.max(0, Number(((tu.balance || 0) - amt).toFixed(2)));
    await db.saveUser(tu.uid, tu);
    await tg.sendMessage(chatId, `✅ Updated balance for <code>${tu.uid}</code>: <b>৳${tu.balance.toFixed(2)} BDT</b>`, { reply_markup: ikb([[btn("👤 Manage User", { callback_data: `adm_view_user|${tu.uid}` })]]) });
  } else if (pa.action === "adm_add_platform" && isAdminUser(uid, env, walletConfig)) {
    try {
      const parts = text.split("|").map((s) => s.trim()).filter(Boolean);
      let rawName = parts[0] || "";
      let inlineIcon = "";
      const customEnt = (msg.entities || []).find((e) => e.type === "custom_emoji");
      if (customEnt && customEnt.offset === 0 && rawName.length > customEnt.length) {
        inlineIcon = rawName.slice(0, customEnt.length).trim();
        rawName = rawName.slice(customEnt.length).trim();
      } else {
        const leadEmoji = rawName.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s+(.+)$/u);
        if (leadEmoji) { inlineIcon = leadEmoji[1]; rawName = leadEmoji[2]; }
      }
      const svc = normalizeServiceName(rawName.trim());
      if (!svc) { await tg.sendMessage(chatId, "❌ Invalid service name. Send a valid name or /cancel."); return new Response("OK"); }
      const existing = platforms[svc] || {};
      const parsed2 = parts[1] ? parseServiceIconInput(parts[1], msg.entities || []) : parseServiceIconInput("", msg.entities || []);
      const eid = parsed2?.emoji_id || existing.emoji_id || "";
      const iconVal = inlineIcon || parsed2?.icon || existing.icon || "";
      const iconUrl = parsed2?.icon_url || existing.icon_url || "";
      platforms[svc] = { name: svc, emoji_id: eid, ...(iconVal ? { icon: iconVal } : {}), ...(iconUrl ? { icon_url: iconUrl } : {}), short: svc.slice(0, 3).toUpperCase() };
      if (!walletConfig.service_rates) walletConfig.service_rates = {};
      if (!walletConfig.service_rates[svc]) walletConfig.service_rates[svc] = { global: 0.5, country: {} };
      await Promise.all([db.savePlatforms(platforms), db.saveWalletConfig(walletConfig)]);
      globalThis._trafficApiCache = null;
      u.pending_action = null; await db.saveUser(uid, u);
      await tg.sendMessage(chatId, `✅ Service ${getPlatformEmojiHtml(svc, platforms)} <b>${escapeHtml(svc)}</b> added!`, { reply_markup: ikb([[btn("🎨 Set Custom Emoji ID", { callback_data: `adm_plat_icon|${svc}`, style: "primary" }), btn("➕ Add Numbers", { callback_data: `adm_add_svc|${svc}`, style: "success" })], [btn("🌐 Manage Services", { callback_data: "adm_platforms_menu" }), btn("👑 Admin Panel", { callback_data: "adm_panel", icon_custom_emoji_id: CUSTOM_EMOJIS.back })]]) });
    } catch (err) {
      await tg.sendMessage(chatId, `❌ <b>Add Service Failed:</b> <code>${escapeHtml(err?.message || String(err))}</code>`);
    }
  } else if (pa.action === "adm_set_platform_icon" && isAdminUser(uid, env, walletConfig)) {
    const svc = pa.service;
    if (!svc || !platforms[svc]) { u.pending_action = null; await db.saveUser(uid, u); await tg.sendMessage(chatId, "❌ Service not found."); return new Response("OK"); }
    const parsed = parseServiceIconInput(text, msg.entities || []);
    if (!parsed) { await tg.sendMessage(chatId, "❌ Send a valid <code>custom_emoji_id</code>, <code>t.me/addemoji/...</code> pack link, custom emoji, normal emoji, or https:// image URL (or /cancel)."); return new Response("OK"); }
    if (parsed.kind === "emoji_pack") {
      const st = await tg.getStickerSet(parsed.pack_name);
      const list = (st?.ok ? (st.result?.stickers || []) : []).filter((s) => s?.custom_emoji_id).slice(0, 24);
      if (!list.length) {
        await tg.sendMessage(chatId, `❌ <code>${escapeHtml(parsed.pack_name)}</code> প্যাক থেকে কোনো Custom Emoji পাওয়া যায়নি। অন্য <code>t.me/addemoji/...</code> প্যাক লিংক দিন বা সরাসরি <code>custom_emoji_id</code> পাঠান।`);
        return new Response("OK");
      }
      const items = list.map((s) => ({ eid: String(s.custom_emoji_id), fb: s.emoji || "🌐" }));
      u.pick_eid_ctx = { svc, items };
      u.pending_action = null;
      await db.saveUser(uid, u);
      const rows = [];
      for (let i = 0; i < items.length; i += 4) {
        rows.push(items.slice(i, i + 4).map((it, j) => btn(`${it.fb}`, { callback_data: `adm_pe|${i + j}`, icon_custom_emoji_id: it.eid, style: "primary" })));
      }
      rows.push([btn("✏️ Enter ID Manually", { callback_data: `adm_plat_icon|${svc}`, style: "success" }), btn("🔙 Back", { callback_data: "adm_platforms_menu" })]);
      await tg.sendMessage(chatId, `🎨 <b>Select Emoji from Pack: ${escapeHtml(st.result?.title || parsed.pack_name)}</b>\n\n<b>${escapeHtml(svc)}</b>-এর জন্য নিচের যেকোনো আইকনে ট্যাপ করুন:`, { reply_markup: ikb(rows) });
      return new Response("OK");
    }
    delete platforms[svc].icon_cleared;
    if (parsed.kind === "emoji_id") {
      platforms[svc].emoji_id = parsed.emoji_id;
      if (parsed.icon && !platforms[svc].icon) platforms[svc].icon = parsed.icon;
      delete platforms[svc].icon_url;
    } else if (parsed.kind === "icon_url") {
      platforms[svc].icon_url = parsed.icon_url;
    } else {
      platforms[svc].emoji_id = "";
      platforms[svc].icon = parsed.icon;
      platforms[svc].icon_cleared = true;
      delete platforms[svc].icon_url;
    }
    await db.savePlatforms(platforms);
    globalThis._trafficApiCache = null;
    u.pending_action = null; await db.saveUser(uid, u);
    const noteUrl = parsed.kind === "icon_url"
      ? `\n🖼️ <b>Mini App Image URL Saved:</b> <code>${escapeHtml(parsed.icon_url)}</code>\n\n⚠️ <i>নোট: টেলিগ্রাম বটের ইনলাইন বাটন ও মেসেজে সরাসরি PNG/Image লিংক দেখানো যায় না (টেলিগ্রামের নিয়ম অনুযায়ী শুধু Mini App-এ ছবি দেখাবে)। বটের বাটনে কাস্টম আইকন দেখাতে চাইলে <code>t.me/addemoji/...</code> প্যাক লিংক বা <code>custom_emoji_id</code> দিন।</i>`
      : `${platforms[svc].emoji_id ? `\n🆔 <b>custom_emoji_id:</b> <code>${escapeHtml(platforms[svc].emoji_id)}</code>` : ""}`;
    await tg.sendMessage(
      chatId,
      `✅ Updated icon for <b>${escapeHtml(svc)}</b>${parsed.kind === "icon_url" ? "" : `: ${getPlatformEmojiHtml(svc, platforms)}`}${noteUrl}`,
      { reply_markup: ikb([[btn("😀 Set Normal Icon", { callback_data: `adm_plat_nicon|${svc}`, style: "primary" }), btn("📋 All Services", { callback_data: "adm_platforms_menu", style: "success" })]]) }
    );
  } else if (pa.action === "adm_set_normal_icon" && isAdminUser(uid, env, walletConfig)) {
    const svc = pa.service;
    if (!svc || !platforms[svc]) { u.pending_action = null; await db.saveUser(uid, u); await tg.sendMessage(chatId, "❌ Service not found."); return new Response("OK"); }
    const raw = text.trim();
    if (!raw) { await tg.sendMessage(chatId, "❌ Send a normal emoji like <code>🎮</code>, <code>💬</code>, <code>🔍</code> (or /cancel)."); return new Response("OK"); }
    platforms[svc].icon = Array.from(raw).slice(0, 4).join("");
    if (!platforms[svc].emoji_id) platforms[svc].icon_cleared = true;
    await db.savePlatforms(platforms);
    globalThis._trafficApiCache = null;
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(
      chatId,
      `✅ Normal icon for <b>${escapeHtml(svc)}</b> set to: <b>${escapeHtml(platforms[svc].icon)}</b>${platforms[svc].emoji_id ? `\n<i>(কাস্টম ইমোজি সক্রিয় থাকলে কাস্টম দেখাবে, নইলে অটোমেটিক ${escapeHtml(platforms[svc].icon)} দেখাবে)</i>` : ""}`,
      { reply_markup: ikb([[btn("🌐 Manage Service", { callback_data: `adm_plat_manage|${svc}`, style: "primary" }), btn("📋 All Services", { callback_data: "adm_platforms_menu", style: "success" })]]) }
    );
  } else if (pa.action === "adm_add_provider" && isAdminUser(uid, env, walletConfig)) {
    const prov = text.trim();
    const provs = await db.getProviders();
    if (prov && !provs.includes(prov)) { provs.push(prov); await db.saveProviders(provs); }
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Provider <b>${escapeHtml(prov)}</b> added!`, { reply_markup: adminPanelKb(uid, env, walletConfig) });
  } else if (pa.action === "adm_otp_api_add" && isAdminUser(uid, env, walletConfig)) {
    const [name, apiUrl, token = ""] = text.split("|").map((s) => s.trim());
    if (!name || !apiUrl) {
      await tg.sendMessage(chatId, "❌ Invalid format. Send: <code>Name | URL | Token</code> (or <code>Name | Full_URL</code>).");
      return new Response("OK");
    }
    if (!walletConfig.otp_inbox_api) walletConfig.otp_inbox_api = { enabled: true, poll_seconds: 2, apis: [] };
    if (!Array.isArray(walletConfig.otp_inbox_api.apis)) walletConfig.otp_inbox_api.apis = [];
    walletConfig.otp_inbox_api.enabled = true;
    walletConfig.otp_inbox_api.poll_seconds = 2;
    walletConfig.otp_inbox_api.apis.push({ id: `api_${nowTs()}`, name, url: apiUrl, token, scheme: "param_token", enabled: true });
    await db.saveWalletConfig(walletConfig); u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ API <b>${escapeHtml(name)}</b> added & enabled!`, { reply_markup: ikb([[btn("📋 Manage APIs", { callback_data: "adm_otp_api_list" }), btn("🔄 Poll Now", { callback_data: "adm_otp_api_poll" })]]) });
  } else if (pa.action === "adm_add_channel" && isAdminUser(uid, env, walletConfig)) {
    const kind = pa.kind === "group" ? "group" : "channel";
    const entry = parseChannelEntry(text);
    entry.kind = kind;
    if (!entry.id) {
      await tg.sendMessage(chatId, "❌ প্রাইভেট ইনভাইট লিংকের (<code>t.me/+...</code>) সাথে অবশ্যই Chat ID দিতে হবে!\n\nসঠিক নিয়ম:\n• Public: <code>@Username</code> বা <code>https://t.me/Username</code>\n• Private: <code>-1001234567890 | https://t.me/+InviteLink</code>\n\nTry again or /cancel.");
      return new Response("OK");
    }
    const chatCheck = await tg.getChat(entry.id).catch(() => null);
    let warnNote = "";
    if (chatCheck?.ok && chatCheck.result?.id) {
      entry.id = String(chatCheck.result.id);
      if (!entry.url && chatCheck.result.username) entry.url = `https://t.me/${chatCheck.result.username}`;
      if (chatCheck.result.title) CHANNEL_TITLE_CACHE[entry.id] = chatCheck.result.title;
      if (chatCheck.result.type === "supergroup" || chatCheck.result.type === "group") entry.kind = "group";
    } else {
      warnNote = `\n⚠️ <i>সতর্কতা: বট এখনো <code>${escapeHtml(entry.id)}</code>-তে অ্যাডমিন এক্সেস পায়নি (${escapeHtml(chatCheck?.description || "Bot must be Admin")})। দয়া করে বটটিকে অ্যাডমিন করুন!</i>`;
    }
    if (!Array.isArray(walletConfig.required_channels)) walletConfig.required_channels = [];
    if (!walletConfig.required_channels.some((c) => parseChannelEntry(c).id === entry.id)) {
      walletConfig.required_channels.push(entry);
    }
    if (entry.kind === "channel" && entry.url && !walletConfig.main_channel_url) {
      walletConfig.main_channel_url = entry.url;
      walletConfig.main_channel_cleared = false;
    }
    walletConfig.channels_updated_at = nowTs();
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const chNow = walletConfig.required_channels.filter((c) => parseChannelEntry(c).kind !== "group").length;
    const grpNow = walletConfig.required_channels.filter((c) => parseChannelEntry(c).kind === "group").length;
    await tg.sendMessage(
      chatId,
      `✅ Added ${entry.kind === "group" ? "👥 <b>Group</b>" : "📢 <b>Channel</b>"}: <code>${escapeHtml(entry.id)}</code>\n📊 <b>Total Force Join:</b> ${chNow}/2 Channels • ${grpNow}/1 Group${warnNote}\n\nসব নন-অ্যাডমিন ইউজার বট /start করলে এগুলোতে জয়েন না করা পর্যন্ত ঢুকতে পারবে না।`,
      { reply_markup: ikb([[btn("➕ Add Channel", { callback_data: "adm_add_ch_kind|channel", style: "success" }), btn("➕ Add Group", { callback_data: "adm_add_ch_kind|group", style: "success" })], [btn("🔒 Force Join Settings", { callback_data: "adm_channels_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) }
    );
  } else if (pa.action === "adm_cmv_title" && isAdminUser(uid, env, walletConfig)) {
    const title = text.trim();
    if (!title || title.length > 60) {
      await tg.sendMessage(chatId, "❌ ১ থেকে ৬০ অক্ষরের মধ্যে একটি সুন্দর নাম লিখুন (অথবা /cancel):");
      return new Response("OK");
    }
    const newId = `m_${nowTs()}_${Math.floor(Math.random() * 900 + 100)}`;
    u.pending_action = { action: "adm_cmv_media", methodId: newId, title };
    await db.saveUser(uid, u);
    await tg.sendMessage(
      chatId,
      `📂 মেথড: <b>${escapeHtml(title)}</b>\n\nএখন একের পর এক যত খুশি মেথড কনটেন্ট পাঠান:\n🎥 <b>ভিডিও</b> (ক্যাপশনসহ/ছাড়া)\n📁 <b>যেকোনো ফাইল</b> (APK, ZIP, PDF, TXT)\n🖼️ <b>ছবি / স্ক্রিনশট</b>\n📝 <b>টেক্সট গাইড / নোট</b>\n🔗 বা <b>লিংক</b> (<code>https://...</code>)\n\nসব পাঠানো হয়ে গেলে <b>✅ Save &amp; Finish</b> চাপুন অথবা /cancel লিখুন।`,
      { reply_markup: ikb([[btn("✅ Save & Finish", { callback_data: `adm_cmv_done|${newId}`, style: "primary" })]]) }
    );
  } else if (pa.action === "adm_cmv_media" && isAdminUser(uid, env, walletConfig)) {
    const title = String(pa.title || "Method");
    const mId = String(pa.methodId || `m_${nowTs()}_${Math.floor(Math.random() * 900 + 100)}`);
    const svcName = pa.service || (mId.startsWith("svc_") ? mId.slice(4) : "");
    const post = extractMethodPostFromMsg(msg, chatId);
    if (!post) {
      await tg.sendMessage(chatId, "❌ দয়া করে একটি <b>ভিডিও, ভয়েস, অডিও, ফাইল, ছবি, টেক্সট</b> অথবা <code>https://</code> লিংক পাঠান (অথবা <b>Done</b> / /cancel)।");
      return new Response("OK");
    }
    const { res: saveInfo } = await db.updateMethodLibraryAtomic(walletConfig, (list) => {
      let target = list.find((x) => String(x?.id || "") === mId);
      if (!target) {
        target = { id: mId, title, ...(svcName ? { service: svcName } : {}), posts: [] };
        list.push(target);
      } else {
        if (svcName && !target.service) target.service = svcName;
        if (!Array.isArray(target.posts)) target.posts = getMethodPosts(target);
      }
      const dupIdx = post.message_id ? target.posts.findIndex((p) => String(p?.chat_id || "") === String(post.chat_id || "") && Number(p?.message_id || 0) === Number(post.message_id)) : -1;
      let insertIdx = dupIdx >= 0 ? dupIdx : target.posts.length;
      if (dupIdx < 0) {
        // Insert in ascending Telegram message_id order within recent concurrent uploads (older=top, newer=bottom)
        while (insertIdx > 0) {
          const prev = target.posts[insertIdx - 1];
          const sameChat = String(prev?.chat_id || "") === String(post.chat_id || "");
          const prevMid = Number(prev?.message_id || 0);
          const nearInTime = Math.abs(Number(prev?.ts || 0) - Number(post.ts || 0)) <= 120;
          if (sameChat && prevMid > 0 && post.message_id > 0 && nearInTime && prevMid > post.message_id) {
            insertIdx--;
          } else {
            break;
          }
        }
        target.posts.splice(insertIdx, 0, post);
      }
      const labels = target.posts.map((p, idx) => escapeHtml(formatMethodPostLabel(p, idx)));
      return { total: target.posts.length, pos: insertIdx + 1, labels };
    });
    const postCount = saveInfo.total;
    const postPos = saveInfo.pos;
    if (pa.methodId !== mId) {
      u.pending_action = { action: "adm_cmv_media", methodId: mId, title, ...(svcName ? { service: svcName } : {}) };
      await db.saveUser(uid, u);
    }
    const kindLabels = { video: "🎥 Video", voice: "🎤 Voice", audio: "🎵 Audio", video_note: "⭕ Video Note", sticker: "✨ Sticker", document: "📁 File", photo: "🖼️ Photo", text: "📝 Text", url: "🔗 Link" };
    const manageCb = svcName ? `adm_cmv_svc|${svcName}` : (mId === "m_main_feed" ? "adm_cmv_chat" : `adm_cmv_view|${mId}`);
    const tailList = saveInfo.labels.length > 8 ? ["...", ...saveInfo.labels.slice(-7)] : saveInfo.labels;
    const orderBlock = tailList.length ? `\n\n📋 <b>বর্তমান ক্রম (উপর থেকে নিচে):</b>\n${tailList.join("\n")}` : "";
    await tg.sendMessage(
      chatId,
      `✅ <b>${escapeHtml(title)}</b>-এ পোস্ট #${postPos} (${kindLabels[post.type] || "Item"}) যুক্ত হয়েছে!${orderBlock}\n\nআরও <b>ভয়েস, ভিডিও, ফাইল, ছবি বা টেক্সট</b> পাঠান অথবা শেষ করতে <b>✅ Save &amp; Finish</b> চাপুন:`,
      { reply_markup: ikb([[btn("✅ Save & Finish", { callback_data: `adm_cmv_done|${mId}`, style: "success" }), btn("📢 Notify Users", { callback_data: `adm_cmv_notify|${mId}`, style: "success" })], [btn("▶️ Preview", { callback_data: `view_method|${mId}`, style: "primary" }), btn("📂 Manage Posts", { callback_data: manageCb, style: "primary" })], [btn("🔙 Services", { callback_data: "adm_method_videos_menu" })]]) }
    );
  } else if (pa.action === "adm_set_method_video" && isAdminUser(uid, env, walletConfig)) {
    const svc = pa.service || "";
    if (!svc) { u.pending_action = null; await db.saveUser(uid, u); return new Response("OK"); }
    const post = extractMethodPostFromMsg(msg, chatId);
    if (!post) {
      await tg.sendMessage(chatId, "❌ একটি <b>ভিডিও / ফাইল / টেক্সট</b> অথবা <code>https://</code> লিংক পাঠান (অথবা /cancel)।");
      return new Response("OK");
    }
    if (!walletConfig.method_videos || typeof walletConfig.method_videos !== "object") walletConfig.method_videos = {};
    walletConfig.method_videos[svc] = post.type === "url" ? post.url : post;
    if (walletConfig.method_videos_enabled === undefined) walletConfig.method_videos_enabled = true;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const savedInfo = post.type === "url" ? `<code>${escapeHtml(post.url)}</code>` : `${methodItemIcon(post)} <b>${escapeHtml(String(post.type).toUpperCase())}</b> (Telegram Server)`;
    await tg.sendMessage(chatId, `✅ <b>${escapeHtml(svc)}</b>-এর নাম্বারের মেথড সেভ হয়েছে!\n${savedInfo}\n\nএখন ইউজাররা <b>${escapeHtml(svc)}</b> নাম্বার নিলেই নিচে <code>📹 ${escapeHtml(svc)} Method video</code> বাটন দেখতে পাবে।`, { reply_markup: ikb([[btn("🎬 Method Menu", { callback_data: "adm_method_videos_menu", style: "primary" })]]) });
  } else if (pa.action === "adm_set_main_channel" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const link = /^https?:\/\/t\.me\//i.test(raw) ? raw : (raw.startsWith("@") ? `https://t.me/${raw.slice(1)}` : (/^[A-Za-z0-9_]{4,}$/.test(raw) ? `https://t.me/${raw}` : ""));
    if (!link) { await tg.sendMessage(chatId, "❌ Invalid link/username. Send <code>@YourChannel</code> or <code>https://t.me/YourChannel</code>, or /cancel."); return new Response("OK"); }
    walletConfig.main_channel_url = link;
    walletConfig.main_channel_cleared = false;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Support <b>Main Channel</b> updated to:\n<code>${escapeHtml(link)}</code>`, { reply_markup: ikb([[btn("📢 Announcement & Channels", { callback_data: "adm_menu_broadcast", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_support_user" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const m = /^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(raw);
    const uname = m ? m[1] : raw.replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{3,32}$/.test(uname)) {
      await tg.sendMessage(chatId, "❌ Invalid username. Send <code>@YourUsername</code> or <code>https://t.me/YourUsername</code>, or /cancel.");
      return new Response("OK");
    }
    walletConfig.support_username = `@${uname}`;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ <b>Live Support Username</b> updated to <code>@${escapeHtml(uname)}</code> (<code>https://t.me/${escapeHtml(uname)}</code>).\n\nইউজারের <b>💬 Support → 💬 Live Support Chat</b> চাপলে এখন সরাসরি আপনার আইডিতে নিয়ে যাবে।`, { reply_markup: ikb([[btn("👤 Support Username Setup", { callback_data: "adm_support_user_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_otp_group_url" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const link = /^https?:\/\/(?:t\.me|telegram\.me)\//i.test(raw) ? raw : (raw.startsWith("@") ? `https://t.me/${raw.slice(1)}` : (/^[A-Za-z0-9_]{3,32}$/.test(raw) ? `https://t.me/${raw}` : ""));
    if (!link) { await tg.sendMessage(chatId, "❌ Invalid Telegram link/username. Send <code>@YourOtpGroup</code> or <code>https://t.me/...</code>. Try again or /cancel."); return new Response("OK"); }
    if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
    if (!walletConfig.channel_logs.otp_group) walletConfig.channel_logs.otp_group = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
    walletConfig.channel_logs.otp_group.channel_url = link;
    walletConfig.channel_logs.otp_group.enabled = true;
    walletConfig.channel_logs.otp_group.manually_disabled = false;
    walletConfig.show_otp_group_btn = true;
    const pubMatch = /^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(link);
    let checkNote = "";
    if (pubMatch && !/^(joinchat|addlist)$/i.test(pubMatch[1])) {
      const chatRes = await tg.getChat(`@${pubMatch[1]}`).catch(() => null);
      if (chatRes?.ok && chatRes.result?.id) {
        walletConfig.channel_logs.otp_group.chat_id = String(chatRes.result.id);
        checkNote = `\n✅ <b>Auto-Connected Chat ID:</b> <code>${escapeHtml(String(chatRes.result.id))}</code>`;
      } else {
        checkNote = `\n⚠️ <b>Note:</b> বট এখনো <code>@${escapeHtml(pubMatch[1])}</code> গ্রুপে মেসেজ পাঠানোর এক্সেস পায়নি (${escapeHtml(chatRes?.description || "Bot must be added as Admin")})। বটটিকে গ্রুপে <b>Admin</b> করুন এবং <b>🧪 Send Test OTP</b> চাপুন।`;
      }
    }
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const resolvedTarget = resolveOtpGroupPostChatId(walletConfig);
    const note = resolvedTarget
      ? `${checkNote}\n\n📨 সব ইউজারের হাইড করা লাইভ OTP এখন <code>${escapeHtml(resolvedTarget)}</code> গ্রুপে যাবে।`
      : `\n\n⚠️ প্রাইভেট গ্রুপে (<code>t.me/+...</code>) লিংক থেকে সরাসরি পোস্ট করা যায় না। গ্রুপের ভিতরে বটকে <b>Admin</b> করে <code>/setotpgroup</code> লিখুন অথবা <code>/id</code> লিখে ID নিয়ে <b>💬 Set Group Chat ID</b>-তে দিন।`;
    await tg.sendMessage(chatId, `✅ <b>OTP Group</b> link updated to:\n<code>${escapeHtml(link)}</code>${note}`, { reply_markup: ikb([[btn("🧪 Send Test Masked OTP", { callback_data: "adm_otp_group_test", style: "success" }), btn("💬 Set Group Chat ID", { callback_data: "adm_set_otp_group_chat_id", style: "primary" })], [btn("📩 OTP Group Settings", { callback_data: "adm_otp_group_menu" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_otp_group_chat_id" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const pubMatch = /^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(raw);
    const cid = /^-?\d+$/.test(raw) ? raw : (pubMatch && !/^(joinchat|addlist)$/i.test(pubMatch[1]) ? `@${pubMatch[1]}` : (raw.startsWith("@") && /^@[A-Za-z0-9_]{3,32}$/.test(raw) ? raw : ""));
    if (!cid) { await tg.sendMessage(chatId, "❌ Invalid Chat ID / Username. Send numeric ID like <code>-1001234567890</code> or <code>@GroupUsername</code>. Try again or /cancel."); return new Response("OK"); }
    if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
    if (!walletConfig.channel_logs.otp_group) walletConfig.channel_logs.otp_group = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
    walletConfig.channel_logs.otp_group.chat_id = cid;
    walletConfig.channel_logs.otp_group.enabled = true;
    walletConfig.channel_logs.otp_group.manually_disabled = false;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ <b>Target OTP Group Chat ID</b> set to <code>${escapeHtml(cid)}</code>!\n\nবটকে ওই গ্রুপের <b>Admin</b> করে নিচের <b>🧪 Send Test OTP</b> চেপে টেস্ট করতে পারেন:`, { reply_markup: ikb([[btn("🧪 Send Test Masked OTP", { callback_data: "adm_otp_group_test", style: "success" })], [btn("📩 OTP Group Settings", { callback_data: "adm_otp_group_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_wd_news_url" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const link = /^https?:\/\/(?:t\.me|telegram\.me)\//i.test(raw) ? raw : (raw.startsWith("@") ? `https://t.me/${raw.slice(1)}` : (/^[A-Za-z0-9_]{3,32}$/.test(raw) ? `https://t.me/${raw}` : ""));
    if (!link) { await tg.sendMessage(chatId, "❌ Invalid Telegram link/username. Send <code>@YourNewsChannel</code> or <code>https://t.me/...</code>. Try again or /cancel."); return new Response("OK"); }
    if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
    if (!walletConfig.channel_logs.withdraw) walletConfig.channel_logs.withdraw = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
    walletConfig.channel_logs.withdraw.channel_url = link;
    walletConfig.channel_logs.withdraw.enabled = true;
    walletConfig.channel_logs.withdraw.manually_disabled = false;
    const pubMatch = /^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(link);
    let checkNote = "";
    if (pubMatch && !/^(joinchat|addlist)$/i.test(pubMatch[1])) {
      const chatRes = await tg.getChat(`@${pubMatch[1]}`).catch(() => null);
      if (chatRes?.ok && chatRes.result?.id) {
        walletConfig.channel_logs.withdraw.chat_id = String(chatRes.result.id);
        checkNote = `\n✅ <b>Auto-Connected Chat ID:</b> <code>${escapeHtml(String(chatRes.result.id))}</code>`;
      } else {
        walletConfig.channel_logs.withdraw.chat_id = `@${pubMatch[1]}`;
        checkNote = `\n⚠️ <b>Note:</b> বট এখনো <code>@${escapeHtml(pubMatch[1])}</code> চ্যানেলে মেসেজ পাঠানোর এক্সেস পায়নি (${escapeHtml(chatRes?.description || "Bot must be added as Admin")})। বটকে চ্যানেলে <b>Admin</b> করে <b>🧪 Send Test Notification</b> চাপুন।`;
      }
    }
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const info = resolveWithdrawNewsChannel(walletConfig);
    const note = info.target
      ? `${checkNote}\n\n📢 এখন থেকে কোনো ইউজার উইথড্র করলে নোটিফিকেশন <code>${escapeHtml(info.target)}</code> চ্যানেলে যাবে।`
      : `\n\n⚠️ প্রাইভেট চ্যানেলের (<code>t.me/+...</code>) ক্ষেত্রে লিংক থেকে সরাসরি পোস্ট করা যায় না। চ্যানেলের ভেতর বটকে <b>Admin</b> বানিয়ে <code>/setnewschannel</code> লিখুন অথবা <b>💬 Set Channel Chat ID</b>-তে ID (যেমন <code>-100...</code>) দিন।`;
    await tg.sendMessage(chatId, `✅ <b>Withdraw News Channel</b> link saved:\n<code>${escapeHtml(link)}</code>${note}`, { reply_markup: ikb([[btn("🧪 Send Test Notification", { callback_data: "adm_wd_news_test", style: "success" }), btn("💬 Set Chat ID", { callback_data: "adm_set_wd_news_id", style: "primary" })], [btn("📢 News Channel Settings", { callback_data: "adm_wd_news_menu" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_wd_news_id" && isAdminUser(uid, env, walletConfig)) {
    const raw = text.trim();
    const pubMatch = /^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{3,32})(?:[/?#].*)?$/i.exec(raw);
    const cid = /^-?\d+$/.test(raw) ? raw : (pubMatch && !/^(joinchat|addlist)$/i.test(pubMatch[1]) ? `@${pubMatch[1]}` : (raw.startsWith("@") && /^@[A-Za-z0-9_]{3,32}$/.test(raw) ? raw : ""));
    if (!cid) { await tg.sendMessage(chatId, "❌ Invalid Chat ID / Username. Send numeric ID like <code>-1001234567890</code> or <code>@ChannelUsername</code>. Try again or /cancel."); return new Response("OK"); }
    if (!walletConfig.channel_logs) walletConfig.channel_logs = {};
    if (!walletConfig.channel_logs.withdraw) walletConfig.channel_logs.withdraw = { enabled: true, chat_id: "", bot_token: "", channel_url: "" };
    walletConfig.channel_logs.withdraw.chat_id = cid;
    walletConfig.channel_logs.withdraw.enabled = true;
    walletConfig.channel_logs.withdraw.manually_disabled = false;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ <b>Withdraw News Channel Chat ID</b> set to <code>${escapeHtml(cid)}</code>!\n\nবটকে ওই চ্যানেলের <b>Admin</b> করে নিচের <b>🧪 Send Test Notification</b> চেপে টেস্ট করতে পারেন:`, { reply_markup: ikb([[btn("🧪 Send Test Notification", { callback_data: "adm_wd_news_test", style: "success" })], [btn("📢 News Channel Settings", { callback_data: "adm_wd_news_menu", style: "primary" }), btn("👑 Admin Panel", { callback_data: "adm_panel" })]]) });
  } else if (pa.action === "adm_set_otp_source_id" && isAdminUser(uid, env, walletConfig)) {
    const cid = text.trim();
    if (!/^-?\d+$/.test(cid)) { await tg.sendMessage(chatId, "❌ Invalid Chat ID (e.g. <code>-1003888145264</code>). Try again or /cancel."); return new Response("OK"); }
    walletConfig.otp_source_chat_id = cid;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ OTP Source Chat ID updated to: <code>${escapeHtml(cid)}</code>`, { reply_markup: adminPanelKb(uid, env, walletConfig) });
  } else if (pa.action === "adm_otp_log_custom" && isAdminUser(uid, env, walletConfig)) {
    const parsedMins = parseBdClockInput(text);
    if (parsedMins === null) {
      await tg.sendMessage(chatId, "❌ সময়টি বোঝা যায়নি। উদাহরণ: <code>6:00 AM</code>, <code>12:00 AM</code>, <code>8:30 PM</code>, বা <code>14:00</code>। আবার লিখুন বা /cancel দিন।");
      return new Response("OK");
    }
    walletConfig = await db.getFreshWalletConfig();
    walletConfig.otp_log_day_start_mins = parsedMins;
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    const view = await buildOtpMissedLogView(db, walletConfig);
    await tg.sendMessage(chatId, `✅ Day Start Time সেট করা হয়েছে: <b>${escapeHtml(formatBdMinutesLabel(parsedMins))}</b>\n\n${view.text}`, { reply_markup: view.kb });
  } else if (pa.action === "adm_add_subadmin" && isSuperAdmin(uid, env)) {
    const sid = text.trim();
    if (!/^\d{5,16}$/.test(sid)) { await tg.sendMessage(chatId, "❌ Invalid User ID. Send numeric Telegram User ID or /cancel."); return new Response("OK"); }
    if (!walletConfig.sub_admins || typeof walletConfig.sub_admins !== "object") walletConfig.sub_admins = {};
    const targetU = await db.getUser(sid);
    walletConfig.sub_admins[sid] = { name: targetU?.name || sid, permissions: ["numbers", "stats", "wallet", "platforms", "broadcast", "otp_inbox"] };
    await db.saveWalletConfig(walletConfig);
    u.pending_action = null; await db.saveUser(uid, u);
    await tg.sendMessage(chatId, `✅ Added Sub-Admin <code>${escapeHtml(sid)}</code>!`, { reply_markup: ikb([[btn("👑 Manage Admins", { callback_data: "adm_manage_admins_menu" })]]) });
  } else if (pa.action === "adm_announcement" && isAdminUser(uid, env, walletConfig)) {
    const hasMedia = Boolean(msg.photo || msg.video || msg.document || msg.audio || msg.voice || msg.animation || msg.sticker || msg.forward_origin || msg.forward_from || msg.forward_from_chat);
    const rawText = String(text || "").trim();
    if (!hasMedia && !rawText) { await tg.sendMessage(chatId, "❌ Please send text, photo, video, document, or a post to announce (or /cancel)."); return new Response("OK"); }
    u.pending_action = null;
    const totalU = await db.countUsers();
    const previewKb = ikb([
      [btn("✅ Send to All Users", { callback_data: "adm_announce_send", style: "success" })],
      [btn("✏️ Edit / Change", { callback_data: "adm_announcement", style: "primary" }), btn("❌ Cancel", { callback_data: "adm_announce_cancel", style: "danger" })],
    ]);
    if (hasMedia) {
      u.draft_announcement = { kind: "copy", from_chat_id: chatId, message_id: msg.message_id };
      await db.saveUser(uid, u);
      const annKb = ikb([[btn("📱 Get Number", { callback_data: "get_number", style: "success" }), btn("📊 Live Traffic", { callback_data: "refresh_traffic", style: "primary" })]]);
      await tg.copyMessage(chatId, chatId, msg.message_id, { reply_markup: annKb });
      await tg.sendMessage(chatId, `📣 <b>Media / Post Announcement Preview</b>\n\n👆 উপরের পোস্টটি হুবহু সবার ইনবক্সে যাবে।\n👥 <b>Recipients:</b> ${totalU} users\n\nপাঠাতে <b>Send to All Users</b> চাপুন:`, { reply_markup: previewKb });
    } else {
      u.draft_announcement = { kind: "text", text: rawText };
      await db.saveUser(uid, u);
      await tg.sendMessage(
        chatId,
        `📣 <b>Announcement Preview</b>\n\n<blockquote>📣 <b>ANNOUNCEMENT</b>\n\n${escapeHtml(rawText)}</blockquote>\n\n👥 <b>Recipients:</b> ${totalU} users\n\nসব ইউজারের ইনবক্সে পাঠাতে <b>Send to All Users</b> চাপুন:`,
        { reply_markup: previewKb }
      );
    }
  }
  return new Response("OK");
}

// ============ 8. CLOUDFLARE PAGES ENTRY POINT (_worker.js) ============
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (url.origin && /^https:\/\//i.test(url.origin)) globalThis._appOrigin = url.origin;

    if (path === "/health") {
      return new Response(JSON.stringify({ ok: true, mode: "single-file-pages-d1", last_webhook_error: globalThis._lastWebhookErr || null }), { headers: { "Content-Type": "application/json" } });
    }

    if (path === "/traffic-app") {
      return new Response(renderTrafficAppHtml(), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }

    if (path === "/api/traffic") {
      if (!env.DB) return new Response(JSON.stringify({ ok: false, error: "Missing DB" }), { status: 500, headers: { "Content-Type": "application/json" } });
      try {
        const nowMs = Date.now(), tc = globalThis._trafficApiCache;
        if (tc && (nowMs - tc.ts < 10000)) {
          return new Response(tc.json, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
        }
        const db = new BotDB(env.DB);
        const mem = globalThis._kvMemCache;
        if (mem && (nowMs - mem.ts < 30000)) {
          for (const [k, v] of Object.entries(mem.data)) {
            if (k !== "numbers_summary_v2") db._cache.set(k, v);
          }
        } else {
          const kvRows = await db.d1.prepare("SELECT key, value FROM kv_store WHERE key IN ('wallet_config', 'platforms', 'numbers_summary_v2', 'traffic_past_summary')").all().catch(() => ({ results: [] }));
          for (const r of (kvRows?.results || [])) {
            try { db._cache.set(r.key, JSON.parse(r.value)); } catch {}
          }
        }
        const [walletConfig, platforms] = await Promise.all([db.getWalletConfig(), db.getPlatforms()]);
        const data = await getTrafficAppData(db, walletConfig, platforms, ctx);
        const json = JSON.stringify(data);
        if (data?.ok) globalThis._trafficApiCache = { ts: nowMs, json };
        return new Response(json, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e?.message || "Traffic load error" }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
      }
    }

    if (request.method === "POST" && path === "/api/traffic-try") {
      if (!env.DB || !env.BOT_TOKEN) return new Response(JSON.stringify({ ok: false, error: "Missing config" }), { status: 500, headers: { "Content-Type": "application/json" } });
      try {
        const body = await request.json().catch(() => ({}));
        const sUid = String(body.uid || "").trim();
        if (!sUid) return new Response(JSON.stringify({ ok: false, error: "Missing user ID" }), { status: 400, headers: { "Content-Type": "application/json" } });
        const db = new BotDB(env.DB), tg = new TelegramAPI(env.BOT_TOKEN);
        await db.preloadCore(sUid);
        const walletConfig = await db.getWalletConfig(), platforms = await db.getPlatforms();
        if (!(await ensureMembership(sUid, sUid, null, db, tg, env, walletConfig))) {
          return new Response(JSON.stringify({ ok: true, joined_required: true }), { headers: { "Content-Type": "application/json" } });
        }
        const summary = await db.getAllNumbersSummary();
        await tg.sendMessage(sUid, `<blockquote><b>${tgEmoji(CUSTOM_EMOJIS.get_number, "📱")} Select a Service</b></blockquote>`, { reply_markup: servicesKbAvailable(summary, walletConfig, platforms) });
        return new Response(JSON.stringify({ ok: true, mode: "select_service" }), { headers: { "Content-Type": "application/json" } });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e?.message || "Failed" }), { status: 500, headers: { "Content-Type": "application/json" } });
      }
    }

    if (path === "/leaderboard-app") {
      return new Response(renderLeaderboardAppHtml(), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }

    if (path === "/api/leaderboard") {
      if (!env.DB) return new Response(JSON.stringify({ ok: false, error: "Missing DB" }), { status: 500, headers: { "Content-Type": "application/json" } });
      const qUid = url.searchParams.get("uid") || null;
      const cacheKey = qUid ? String(qUid) : "anon";
      const nowMs = Date.now();
      const lMap = globalThis._lbApiCacheMap || (globalThis._lbApiCacheMap = new Map());
      const lHit = lMap.get(cacheKey);
      if (lHit && (nowMs - lHit.ts < 10000)) {
        return new Response(lHit.json, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
      }
      const db = new BotDB(env.DB), tg = env.BOT_TOKEN ? new TelegramAPI(env.BOT_TOKEN) : null;
      await db.preloadCore(qUid);
      const data = await getLeaderboardAppData(db, qUid, tg);
      const json = JSON.stringify(data);
      if (lMap.size > 300) lMap.clear();
      if (data?.ok) lMap.set(cacheKey, { ts: nowMs, json });
      return new Response(json, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }

    if (path === "/setup") {
      const secret = url.searchParams.get("secret") || "";
      if (env.CRON_SECRET && secret !== env.CRON_SECRET) return new Response("Unauthorized", { status: 401 });
      if (!env.DB) return new Response("D1 binding 'DB' not found!", { status: 500 });
      const setupDb = new BotDB(env.DB);
      await setupDb.initSchema();
      await setupDb.getAllNumbersSummary(true);
      return new Response(JSON.stringify({ ok: true, message: "D1 tables & indexes initialized!" }), { headers: { "Content-Type": "application/json" } });
    }

    if (path === "/cron") {
      const secret = url.searchParams.get("secret") || "";
      if (env.CRON_SECRET && secret !== env.CRON_SECRET) return new Response("Unauthorized", { status: 401 });
      const db = new BotDB(env.DB), tg = new TelegramAPI(env.BOT_TOKEN);
      await db.ensureExtraIndexes();
      await db.preloadCore();
      const [walletConfig, platforms] = await Promise.all([db.getWalletConfig(), db.getPlatforms()]);
      const lbPaid = await checkAndAutoPayoutLeaderboard(db, tg).catch(() => false);
      const polled = await pollOtpInboxApis(db, tg, walletConfig, platforms, false, null, ctx);
      const nowMs = Date.now();
      if (!globalThis._lastSumReconcileTs || (nowMs - globalThis._lastSumReconcileTs) >= 120000) {
        globalThis._lastSumReconcileTs = nowMs;
        const pSum = db.getAllNumbersSummary(true).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(pSum); else await pSum;
      }
      if (!globalThis._lastCronCleanupTs || (nowMs - globalThis._lastCronCleanupTs) >= 1800000) {
        globalThis._lastCronCleanupTs = nowMs;
        const pClean = Promise.all([db.cleanupExpiredSold(), db.cleanupSeenApiMsgs(), db.cleanupOldOtpEvents()]).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(pClean); else await pClean;
      }
      const watchOn = url.searchParams.get("watch") !== "0";
      if (watchOn) triggerOtpWatchWindow(db, tg, walletConfig, platforms, ctx, 27000, 2000);
      return new Response(JSON.stringify({ ok: true, polled, lbPaid, watching: watchOn }), { headers: { "Content-Type": "application/json" } });
    }

    if ((request.method === "POST" || request.method === "GET") && path === "/api/otp") {
      const authHdr = request.headers.get("authorization") || "";
      const bearerSecret = authHdr.toLowerCase().startsWith("bearer ") ? authHdr.slice(7).trim() : "";
      const secret = url.searchParams.get("secret") || request.headers.get("x-cron-secret") || bearerSecret || "";
      if (env.CRON_SECRET && secret !== env.CRON_SECRET) return new Response("Unauthorized", { status: 401 });
      if (!env.BOT_TOKEN || !env.DB) return new Response("Missing BOT_TOKEN or DB", { status: 500 });
      try {
        let body = {};
        if (request.method === "POST") {
          const ct = (request.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("application/json")) {
            body = await request.json().catch(() => ({}));
          } else if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
            const fd = await request.formData();
            for (const [k, v] of fd.entries()) body[k] = v;
          } else {
            body = await request.json().catch(() => ({}));
          }
        }
        const db = new BotDB(env.DB), tg = new TelegramAPI(env.BOT_TOKEN);
        await db.preloadCore();
        const walletConfig = await db.getWalletConfig(), platforms = await db.getPlatforms();
        if (Array.isArray(body.items) && body.items.length) {
          let deliveredCount = 0;
          const byNum = new Map();
          for (const item of body.items) {
            const iNum = String(item.number || item.phone || item.num || item.did || "").trim();
            const iSms = String(item.sms || item.message || item.text || item.msg || item.body || "");
            if (!iNum || !iSms) continue;
            const k = iNum.replace(/[^\d]/g, "") || iNum;
            if (!byNum.has(k)) byNum.set(k, []);
            byNum.get(k).push(item);
          }
          const groups = [...byNum.values()];
          for (let i = 0; i < groups.length; i += 8) {
            await Promise.all(groups.slice(i, i + 8).map(async (grp) => {
              const batchOcc = new Map();
              for (const item of grp) {
                const iNum = String(item.number || item.phone || item.num || item.did || "").trim();
                const iSms = String(item.sms || item.message || item.text || item.msg || item.body || "");
                const iSvc = normalizeServiceName(item.service || item.cli || item.app || item.sender || "Unknown");
                const iCode = String(item.code || item.otp || extractOtpCode(iSms, [iNum]) || "N/A");
                const baseTag = String(item.id || item.dt || item.ts || "");
                const occKey = `${baseTag}|${iCode}|${fnvHash(iSms)}`;
                const occ = (batchOcc.get(occKey) || 0) + 1;
                batchOcc.set(occKey, occ);
                const iTag = occ > 1 ? `${baseTag || "batch"}#occ${occ}` : baseTag;
                if (await deliverVerifiedOtp(db, tg, walletConfig, platforms, iNum, iSvc, iCode, iSms, iTag, ctx)) {
                  deliveredCount++;
                }
              }
            }));
          }
          return new Response(JSON.stringify({ ok: true, delivered: deliveredCount, total: body.items.length }), { headers: { "Content-Type": "application/json" } });
        }
        const rawNum = String(body.number || body.phone || body.num || body.did || url.searchParams.get("number") || url.searchParams.get("phone") || url.searchParams.get("num") || "").trim();
        const rawSms = String(body.sms || body.message || body.text || body.msg || body.body || url.searchParams.get("sms") || url.searchParams.get("message") || url.searchParams.get("text") || "");
        const rawSvc = normalizeServiceName(body.service || body.cli || body.app || body.sender || url.searchParams.get("service") || url.searchParams.get("cli") || "Unknown");
        const rawCode = String(body.code || body.otp || url.searchParams.get("code") || url.searchParams.get("otp") || extractOtpCode(rawSms, [rawNum]) || "N/A");
        const rawTag = String(body.id || body.dt || body.ts || url.searchParams.get("id") || url.searchParams.get("dt") || url.searchParams.get("ts") || "");
        const delivered = await deliverVerifiedOtp(db, tg, walletConfig, platforms, rawNum, rawSvc, rawCode, rawSms, rawTag, ctx);
        return new Response(JSON.stringify({ ok: true, delivered }), { headers: { "Content-Type": "application/json" } });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message }), { status: 400, headers: { "Content-Type": "application/json" } });
      }
    }

    if (request.method === "POST" && (path === "/webhook" || path === "/telegram-webhook" || path === "/")) {
      if (!env.BOT_TOKEN || !env.DB) return new Response("Missing BOT_TOKEN or DB binding", { status: 500 });
      try {
        const update = await request.json();
        const work = handleTelegramUpdate(update, env, ctx).catch((e) => {
          globalThis._lastWebhookErr = { ts: nowTs(), msg: String(e?.message || e) };
          console.error("Webhook error:", e);
        });
        if (ctx?.waitUntil) {
          ctx.waitUntil(work);
          return new Response("OK", { status: 200 });
        }
        await work;
        return new Response("OK", { status: 200 });
      } catch (e) {
        return new Response("Error: " + e.message, { status: 500 });
      }
    }

    return new Response(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>SMS Bot</title></head><body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;display:flex;justify-content:center;align-items:center;height:100vh;margin:0"><div style="background:#1e293b;padding:2rem;border-radius:12px;text-align:center"><h2 style="color:#38bdf8;margin-top:0">Telegram SMS Bot Online</h2><p>Running on Cloudflare Pages (_worker.js) + D1</p></div></body></html>`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  },
};
