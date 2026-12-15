// Agmarknet uses English names like "Bhindi(Ladies Finger)" or "Ridgeguard(Tori)".
// This table adds a clean English label, a Gujarati name and a category.
// Add rows here when you see a new commodity in the data.

const TABLE = [
  // [match regex, English label, Gujarati, category]
  // Order matters: the first match wins. Look-alikes (dry seed vs fresh vegetable) come first.
  [/guar ?seed|beans ?seed/i, 'Guar seed', 'ગુવાર બીજ', 'grain'],
  [/onion ?green|spring ?onion/i, 'Spring onion', 'લીલી ડુંગળી', 'leafy'],
  [/peas.*dry|dry ?peas|peas\(dry\)/i, 'Dry peas', 'સૂકા વટાણા', 'grain'],
  [/methi.*seed/i, 'Methi seeds', 'મેથી દાણા', 'grain'],
  [/cor+iander.*seed/i, 'Coriander seed', 'ધાણા', 'grain'],
  [/ginger.*dry|dry ?ginger/i, 'Dry ginger', 'સૂંઠ', 'grain'],
  [/turmeric.*raw|raw ?turmeric/i, 'Turmeric (raw)', 'લીલી હળદર', 'veg'],
  [/^toria/i, 'Toria (oilseed)', 'તોરિયા', 'grain'],
  [/kabuli|chickpea/i, 'Kabuli chana', 'કાબુલી ચણા', 'grain'],
  [/mogari|mogri|rat ?tail/i, 'Mogri (radish pods)', 'મોગરી', 'veg'],
  [/^rice/i, 'Rice', 'ચોખા', 'grain'],
  [/cotton ?seed/i, 'Cotton seed', 'કપાસિયા', 'grain'],
  [/urd ?dal|urad ?dal/i, 'Urad dal', 'અડદ દાળ', 'grain'],
  [/lentil(?!.*dal)/i, 'Lentil (Masur)', 'મસૂર', 'grain'],
  [/sunflower/i, 'Sunflower seed', 'સૂર્યમુખી', 'grain'],
  [/turmeric/i, 'Turmeric (dry)', 'હળદર', 'grain'],
  [/bhindi|ladies/i, 'Ladies finger (Bhindi)', 'ભીંડા', 'veg'],
  [/brinjal|baingan/i, 'Brinjal', 'રીંગણ', 'veg'],
  [/^tomato/i, 'Tomato', 'ટામેટા', 'veg'],
  [/^onion/i, 'Onion', 'ડુંગળી', 'veg'],
  [/^potato/i, 'Potato', 'બટાકા', 'veg'],
  [/cabbage/i, 'Cabbage', 'કોબીજ', 'veg'],
  [/cauliflower/i, 'Cauliflower', 'ફુલાવર', 'veg'],
  [/green chilli|chilly/i, 'Green chilli', 'લીલા મરચાં', 'veg'],
  [/capsicum/i, 'Capsicum', 'સિમલા મરચાં', 'veg'],
  [/bitter ?gourd|karela/i, 'Bitter gourd', 'કારેલા', 'veg'],
  [/bottle ?gourd|lauki/i, 'Bottle gourd', 'દૂધી', 'veg'],
  [/ridge ?g[oua]+rd|tori/i, 'Ridge gourd', 'તુરિયા', 'veg'],
  [/sponge ?gourd/i, 'Sponge gourd', 'ગલકા', 'veg'],
  [/snake ?g[oua]+rd/i, 'Snake gourd', 'પડવળ', 'veg'],
  [/pointed ?gourd|parval/i, 'Pointed gourd (Parval)', 'પરવળ', 'veg'],
  [/little ?gourd|kundru|ivy/i, 'Ivy gourd (Tindora)', 'ટીંડોરા', 'veg'],
  [/spine ?gourd|kantola/i, 'Spine gourd (Kantola)', 'કંટોલા', 'veg'],
  [/^tinda/i, 'Tinda', 'ટીંડા', 'veg'],
  [/round ?gourd/i, 'Round gourd', 'ગોળ ટીંડા', 'veg'],
  [/ash ?gourd|petha/i, 'Ash gourd', 'ભૂરું કોળું', 'veg'],
  [/long ?melon|kakri/i, 'Long melon (Kakdi)', 'ચીભડું', 'veg'],
  [/cucumb/i, 'Cucumber', 'કાકડી', 'veg'],
  [/carrot/i, 'Carrot', 'ગાજર', 'veg'],
  [/beetroot/i, 'Beetroot', 'બીટ', 'veg'],
  [/raddish|radish/i, 'Radish', 'મૂળા', 'veg'],
  [/pumpkin/i, 'Pumpkin', 'કોળું', 'veg'],
  [/drumstick/i, 'Drumstick', 'સરગવો', 'veg'],
  // In Agmarknet "Cluster beans" is the vegetable; plain "Guar" is the dry seed (a grain)
  [/cluster ?beans/i, 'Cluster beans (Guvar)', 'ગુવાર', 'veg'],
  // "Cowpea (Lobia/Karamani)" is the dry pulse, "Cowpea(Veg)" the green pods: separate products
  [/lobia|karamani/i, 'Cowpea beans (Lobia)', 'ચોળા', 'grain'],
  [/cowpea/i, 'Cowpea (Chori)', 'ચોળી', 'veg'],
  [/french ?beans/i, 'French beans', 'ફણસી', 'veg'],
  [/surat ?beans|papdi|papadi/i, 'Surti papdi', 'સુરતી પાપડી', 'veg'],
  [/indian ?beans|seam|valor/i, 'Indian beans (Valor)', 'વાલોર', 'veg'],
  [/peas|pea pod|matar/i, 'Green peas', 'લીલા વટાણા', 'veg'],
  [/(arhar|\btur\b).*(pod|green|fali)/i, 'Pigeon pea pods (Tuver)', 'લીલી તુવેર', 'veg'],
  [/elephant ?yam|suran/i, 'Elephant foot yam (Suran)', 'સૂરણ', 'veg'],
  [/sweet ?potato/i, 'Sweet potato', 'શક્કરિયા', 'veg'],
  [/colacasia|arvi/i, 'Colocasia (Arvi)', 'અળવી', 'veg'],
  [/^yam|ratalu/i, 'Purple yam (Ratalu)', 'રતાળુ', 'veg'],
  [/ginger/i, 'Ginger', 'આદુ', 'veg'],
  [/garlic/i, 'Garlic', 'લસણ', 'veg'],
  [/coriander/i, 'Coriander leaves', 'કોથમીર', 'leafy'],
  [/methi/i, 'Fenugreek leaves (Methi)', 'મેથી', 'leafy'],
  [/spinach|palak/i, 'Spinach', 'પાલક', 'leafy'],
  [/mint|pudina/i, 'Mint', 'ફુદીનો', 'leafy'],
  [/lemon|lime/i, 'Lemon', 'લીંબુ', 'fruit'],
  [/banana ?- ?green|raw banana/i, 'Raw banana', 'કાચા કેળા', 'veg'],
  [/banana/i, 'Banana', 'કેળા', 'fruit'],
  [/mango/i, 'Mango', 'કેરી', 'fruit'],
  [/papaya/i, 'Papaya', 'પપૈયું', 'fruit'],
  [/pine ?apple/i, 'Pineapple', 'અનાનસ', 'fruit'],
  [/apple/i, 'Apple', 'સફરજન', 'fruit'],
  [/pomegranate/i, 'Pomegranate', 'દાડમ', 'fruit'],
  [/guava/i, 'Guava', 'જામફળ', 'fruit'],
  [/grapes/i, 'Grapes', 'દ્રાક્ષ', 'fruit'],
  [/orange/i, 'Orange', 'સંતરા', 'fruit'],
  [/water ?melon/i, 'Watermelon', 'તરબૂચ', 'fruit'],
  [/chikoos|sapota|chiku/i, 'Chikoo', 'ચીકુ', 'fruit'],

  // Grains, pulses and oilseeds (some smaller Surat district APMCs report these)
  [/groundnut.*pod.*raw|groundnut pods \(raw\)/i, 'Groundnut pods (raw)', 'લીલી મગફળી', 'veg'],
  [/groundnut/i, 'Groundnut', 'મગફળી', 'grain'],
  [/^guar/i, 'Guar seed', 'ગુવાર બીજ', 'grain'],
  // word boundaries: "urd" must not match the end of "gourd"
  [/black gram|\burd\b|urad/i, 'Black gram (Urad)', 'અડદ', 'grain'],
  [/chholia|gram raw|green chick/i, 'Green chickpeas (Chholia)', 'લીલા ચણા', 'veg'],
  [/bengal gram|^gram/i, 'Bengal gram (Chana)', 'ચણા', 'grain'],
  [/green gram|moong/i, 'Green gram (Moong)', 'મગ', 'grain'],
  // "Red Gram" and "Arhar (Tur/Red Gram)(Whole)" are reported as separate products on the same day
  [/^red gram$/i, 'Red gram', 'લાલ તુવેર', 'grain'],
  [/arhar|\btur\b/i, 'Pigeon pea (Tuver)', 'તુવેર', 'grain'],
  [/paddy|rice/i, 'Paddy / Rice', 'ડાંગર', 'grain'],
  [/wheat/i, 'Wheat', 'ઘઉં', 'grain'],
  [/jowar|sorghum/i, 'Jowar', 'જુવાર', 'grain'],
  [/bajra/i, 'Bajra', 'બાજરી', 'grain'],
  [/maize/i, 'Maize', 'મકાઈ', 'grain'],
  [/cotton/i, 'Cotton', 'કપાસ', 'grain'],
  [/castor/i, 'Castor seed', 'એરંડા', 'grain'],
  [/sesam|\btil\b/i, 'Sesame (Til)', 'તલ', 'grain'],
];

// How people type the Gujarati names in English letters. The first spelling is shown
// next to the Gujarati name; all of them work in search. Add more spellings freely.
const ROMAN = {
  'ગુવાર બીજ': 'guvar bij, guar bij', 'લીલી ડુંગળી': 'lili dungli, lili dungri, lilo kando',
  'સૂકા વટાણા': 'suka vatana', 'મેથી દાણા': 'methi dana', 'ધાણા': 'dhana', 'સૂંઠ': 'sunth',
  'લીલી હળદર': 'lili haldar, lili halad', 'હળદર': 'haldar, halad',
  'ભીંડા': 'bhinda, bhindo, bhindi', 'રીંગણ': 'ringan, ringna, ringda, baingan, vengan', 'ટામેટા': 'tameta, tamatar',
  'ડુંગળી': 'dungli, dungri, kanda, pyaz, pyaj', 'બટાકા': 'bataka, batata, aloo, alu', 'કોબીજ': 'kobij, kobi, patta gobhi, band gobhi',
  'ફુલાવર': 'fulavar, flower, fulgobi, gobhi, phool gobhi', 'લીલા મરચાં': 'lila marcha, marcha, mircha, mirchi, hari mirch',
  'સિમલા મરચાં': 'simla marcha, simla mirch', 'કારેલા': 'karela', 'દૂધી': 'dudhi, lauki, ghiya',
  'તુરિયા': 'turiya, turia, tori, turai', 'ગલકા': 'galka', 'પડવળ': 'padval', 'પરવળ': 'parval, parwal',
  'ટીંડોરા': 'tindora, tindola, ghiloda, kundru', 'કંટોલા': 'kantola, kankoda', 'ટીંડા': 'tinda',
  'ગોળ ટીંડા': 'gol tinda', 'ભૂરું કોળું': 'bhuru kolu, petha', 'ચીભડું': 'chibhdu',
  'કાકડી': 'kakdi, kheera, khira', 'ગાજર': 'gajar', 'બીટ': 'bit, beet', 'મૂળા': 'mula, muli, mooli',
  'કોળું': 'kolu, kaddu, kaddoo', 'સરગવો': 'sargavo, saragvo, sing, saragva, drumstick, sahjan', 'ગુવાર': 'guvar, guar, gawar, gavar',
  'ચોળા': 'chola', 'ચોળી': 'chori, choli, lobia phali', 'ફણસી': 'fansi, french bean, beans', 'સુરતી પાપડી': 'surti papdi, papdi',
  'વાલોર': 'valor, val papdi, sem, sem phali', 'લીલા વટાણા': 'lila vatana, vatana, matar', 'લીલી તુવેર': 'lili tuver, tuver sing',
  'સૂરણ': 'suran, jimikand', 'શક્કરિયા': 'shakkariya, sakariya, shakarkand, shakarkandi', 'અળવી': 'alvi, arvi, arbi',
  'રતાળુ': 'ratalu', 'આદુ': 'adu, adrak', 'લસણ': 'lasan, lahsun, lehsun', 'કોથમીર': 'kothmir, dhana bhaji, dhaniya, dhania',
  'મેથી': 'methi, methi bhaji', 'પાલક': 'palak', 'ફુદીનો': 'fudino, pudina', 'લીંબુ': 'limbu, nimbu',
  'કાચા કેળા': 'kacha kela', 'કેળા': 'kela', 'કેરી': 'keri', 'પપૈયું': 'papaiyu, papaya',
  'અનાનસ': 'ananas', 'સફરજન': 'safarjan', 'દાડમ': 'dadam', 'જામફળ': 'jamfal',
  'દ્રાક્ષ': 'draksh', 'સંતરા': 'santra', 'તરબૂચ': 'tarbuch', 'ચીકુ': 'chiku',
  'લીલી મગફળી': 'lili magfali, lili sing', 'મગફળી': 'magfali, shing, sing, moongfali', 'અડદ': 'adad, urad',
  'લીલા ચણા': 'lila chana, chholia, popta, hara chana', 'ચણા': 'chana', 'મગ': 'mag, moong', 'લાલ તુવેર': 'lal tuver',
  'તુવેર': 'tuver, arhar, toor', 'ડાંગર': 'dangar', 'ઘઉં': 'ghau, gehun, gehu', 'જુવાર': 'juvar', 'બાજરી': 'bajri',
  'તોરિયા': 'toria', 'કાબુલી ચણા': 'kabuli chana, chhole', 'મોગરી': 'mogri, mogari', 'ચોખા': 'chokha, chaval', 'કપાસિયા': 'kapasiya', 'અડદ દાળ': 'adad dal, urad dal', 'મસૂર': 'masur', 'સૂર્યમુખી': 'suryamukhi',
  'મકાઈ': 'makai, makka, bhutta', 'કપાસ': 'kapas', 'એરંડા': 'eranda, divela', 'તલ': 'tal',
};

// Fallback: simple Gujarati script -> English letters, for names not in ROMAN above
const CONS = { 'ક': 'k', 'ખ': 'kh', 'ગ': 'g', 'ઘ': 'gh', 'ઙ': 'n', 'ચ': 'ch', 'છ': 'chh', 'જ': 'j', 'ઝ': 'z', 'ઞ': 'n',
  'ટ': 't', 'ઠ': 'th', 'ડ': 'd', 'ઢ': 'dh', 'ણ': 'n', 'ત': 't', 'થ': 'th', 'દ': 'd', 'ધ': 'dh', 'ન': 'n',
  'પ': 'p', 'ફ': 'f', 'બ': 'b', 'ભ': 'bh', 'મ': 'm', 'ય': 'y', 'ર': 'r', 'લ': 'l', 'ળ': 'l', 'વ': 'v',
  'શ': 'sh', 'ષ': 'sh', 'સ': 's', 'હ': 'h' };
const VOWELS = { 'અ': 'a', 'આ': 'a', 'ઇ': 'i', 'ઈ': 'i', 'ઉ': 'u', 'ઊ': 'u', 'ઋ': 'ru', 'એ': 'e', 'ઐ': 'ai', 'ઓ': 'o', 'ઔ': 'au' };
const SIGNS = { 'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ru', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au' };
export function romanize(gu) {
  const ch = [...gu];
  let out = '';
  ch.forEach((c, i) => {
    const next = ch[i + 1];
    if (CONS[c]) {
      out += CONS[c];
      // inherent "a" unless a vowel sign / virama follows, or it ends the word
      if (!(next in SIGNS) && next !== '્' && next && next !== ' ' && next !== 'ં') out += 'a';
    } else if (VOWELS[c]) out += VOWELS[c];
    else if (SIGNS[c]) out += SIGNS[c];
    else if (c === 'ં' || c === 'ઁ') out += 'n';
    else if (c === ' ') out += ' ';
  });
  return out;
}

export function describe(commodity) {
  const withRoman = (en, gu, category) => ({ en, gu, category, roman: gu ? (ROMAN[gu] ?? romanize(gu)) : '' });
  // A name that is already one of our standard labels maps to itself
  for (const [, en, gu, category] of TABLE) {
    if (commodity === en) return withRoman(en, gu, category);
  }
  for (const [re, en, gu, category] of TABLE) {
    if (re.test(commodity)) return withRoman(en, gu, category);
  }
  return { en: commodity, gu: '', category: 'other', roman: '' };
}

/**
 * The same item is spelled differently across datasets and years
 * ("Pea Pod/Pea Cod/हरी मटर", "Peas Wet"...). Everything is saved under one standard name.
 */
export const canonicalName = (raw) => describe(String(raw).trim()).en;

const squash = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');

/** Variety that only repeats the item name ("Bhindi" for Bhindi) is stored as "Other". */
export function cleanVariety(rawCommodity, variety) {
  const v = squash(variety);
  if (!v || v === 'other') return 'Other';
  if (squash(rawCommodity).includes(v) || squash(canonicalName(rawCommodity)).includes(v)) return 'Other';
  return String(variety).trim();
}
