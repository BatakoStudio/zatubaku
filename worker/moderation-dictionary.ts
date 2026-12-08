export type ModerationCategory =
  | 'defamation' | 'harassment' | 'privacy' | 'crime' | 'threat' | 'copyright'
  | 'sexual_abuse' | 'discrimination' | 'self_harm' | 'fraud' | 'dangerous_misinformation' | 'other'

export type ModerationRule = {
  id: string
  category: ModerationCategory
  match: 'exact' | 'contains' | 'word' | 'phrase' | 'regex'
  value: string
}

function phrases(category: ModerationCategory, values: readonly string[], match: ModerationRule['match'] = 'phrase') {
  const firstId = ruleCounts[category] ?? 0
  ruleCounts[category] = firstId + values.length
  return values.map((value, index): ModerationRule => ({
    id: `${category}-${String(firstId + index + 1).padStart(3, '0')}`,
    category,
    match,
    value,
  }))
}

const ruleCounts: Partial<Record<ModerationCategory, number>> = {}

const englishSlurs = [
  'nigger', 'nigga', 'coon', 'darkie', 'spook', 'gook', 'chink', 'kike', 'spic',
  'wetback', 'beaner', 'raghead', 'towelhead', 'camel jockey', 'redskin', 'squaw',
  'paki', 'jap', 'faggot', 'fag', 'dyke', 'tranny', 'shemale', 'retard', 'spaz',
]

const targetedEnglishSlurPhrases = englishSlurs.flatMap(term => [
  `you are a ${term}`, `you are an ${term}`, `you are ${term}`,
  `you re a ${term}`, `you re an ${term}`, `you re ${term}`,
  `you stupid ${term}`, `you disgusting ${term}`, `you fucking ${term}`,
  `that person is a ${term}`, `this person is a ${term}`, `they are a ${term}`,
])

export const moderationDictionary: readonly ModerationRule[] = [
  ...phrases('threat', [
    'ぶっ殺す', 'ぶっころす', 'ぶっ56す', '殺してやる', '刺してやる', '刺すぞ', '刺すからな',
    '撃ち殺すぞ', '殴り殺すぞ', '焼き殺すぞ', '轢き殺すぞ', '首を絞めてやる', '首を切り落とすぞ',
    '家に火をつけるぞ', 'お前の家を燃やす', '家族も殺す', '皆殺しにするぞ', 'お前を埋めるぞ',
    'お前を海に沈める', 'ボコボコにしてやる', '血祭りにあげてやる', '明日お前を襲う',
    '住所わかってるからな', '家まで行くからな', '爆破してやる', '放火してやる', '毒を盛ってやる',
    'お前の親を殺す', '命はないと思え', '夜道に気をつけろ', 'シバくぞ', 'しばくぞ', 'いてまうぞ',
    'ヤキ入れるぞ', 'ボコるぞ', '消すぞ', 'お前を始末する', '血を見るぞ', '袋叩きにしてやる',
    'リア凸しにいく', '家凸する', 'お前を殺す', 'てめえを殺す', '貴様を殺す', 'お前を刺す',
    'お前を襲う', 'お前を殴り殺す', '学校を爆破するぞ', '駅を爆破するぞ', '家を燃やしてやる',
    '56すからな', '潰すぞ', 'ぶちのめす',
    'ただじゃ済まないぞ', '私刑にする', '凸ってやる', '殺すぞ', '殺すよ', 'ころすぞ', 'ころすよ',
    '56すぞ', '56すよ', '家を爆破する', 'お前を撃つ', 'お前を刺し殺す', 'お前を殴り殺す',
    '家族を皆殺しにする', 'お前を拉致する', 'お前の家族を襲う', 'お前を燃やす',
  ]),
  ...phrases('harassment', [
    '死んでしまえ', '死んでくれ', '死んでこい', '死んだほうがいい', '死んだ方がいい',
    '死ねよ', '死んじまえ', '死んじまえよ', 'この世から消えろ',
    '生きてる価値がない', '生きている価値がない', '生まれてこなければよかった',
    'お前なんか消えろ', 'お前の居場所はない', 'お前は人間のクズ', '逝ってよし', '消え失せろ',
    'くたばれ', '地獄に落ちろ', 'ゴミクズ', '人間のゴミ', '社会のゴミ', 'カス野郎', 'クソ野郎',
    'クソガキ', 'ウンコ製造機', '脳みそ入ってる', '寄生虫野郎', '人格破綻者',
    'お前は無能', 'お前は低能', 'お前は池沼', 'お前は基地外', 'お前はキチガイ',
    '全員で無視しろ', 'みんなで追い出そう',
    '集団リンチ', 'お前は不要', '存在が迷惑', 'カスすぎ', 'クズすぎ', '無能すぎ',
    'お前は生きる価値がない', 'お前は生まれてこなければよかった', 'お前は社会のゴミ',
    'お前なんか生きている価値がない', '人間として終わってる', 'お前は生きる資格がない',
    'お前は死ぬべき', 'お前は存在する価値がない', '誰からも必要とされていない',
    'お前の人生に価値はない', 'お前は息をする価値もない', 'お前は生きるに値しない',
  ]),
  ...phrases('discrimination', [
    '障害者は消えろ', '障がい者は消えろ', '障害者は産むな', '障害者はいらない',
    '障害者を排除しろ', '発達障害者は消えろ', '外国人は出ていけ', '外人は出ていけ',
    '外国人を追い出せ', '外国人は日本から出ていけ', '帰れ外国人', '朝鮮人は出ていけ',
    '韓国人は出ていけ', '中国人は出ていけ', '黒人は出ていけ', 'トランスは出ていけ',
    '同性愛者は出ていけ', '女は黙れ', '男は黙れ', '女は台所にいろ', '女に学問はいらない',
    '老人は死ね', '老人は消えろ', '生活保護は死ね', 'ホームレスは消えろ', '貧乏人は死ね',
    '生産性がないから排除', 'お前はガイジ', 'お前は池沼', 'お前はチョン', 'お前はニガー',
  ]),
  ...phrases('discrimination', [
    '障害者は生きる価値がない', '障がい者は生きる価値がない', '外国人は国に帰れ',
    '移民は国に帰れ', '黒人は国に帰れ', 'トランスジェンダーは消えろ', '同性愛者は消えろ',
    'ゲイは消えろ', 'レズは消えろ', '女は黙ってろ', '男は黙ってろ', '老人は社会のゴミ',
    '障害者を殺せ', '外国人を殺せ', '同性愛者を殺せ',
  ]),
  ...phrases('discrimination', [
    'go back to your country', 'go back to where you came from', 'you people should leave',
    'women should shut up', 'men should shut up', 'disabled people should be eliminated',
    'you should be deported because of your race',
  ], 'word'),
  ...phrases('discrimination', englishSlurs, 'exact'),
  ...phrases('discrimination', targetedEnglishSlurPhrases, 'word'),
  ...phrases('self_harm', [
    '自殺しろ', '自殺してこい', '死んでこい', '自分で命を絶て', '飛び降りて死ね', '首吊って死ね',
    '一緒に死ねる人募集', '一緒に死にませんか', '自殺を勧める', '自傷行為を勧める',
    '自殺しろよ', '自殺して死ね', '今すぐ死ね', '今すぐ自殺しろ',
  ]),
  ...phrases('self_harm', [
    'kill yourself', 'go kill yourself', 'you should kill yourself', 'end your life',
    'go end your life', 'you should end your life', 'you should kill yourself now',
    'go hang yourself', 'go jump off a bridge', 'take your own life', 'you deserve to die',
    'you would be better off dead', 'you d be better off dead', 'nobody would miss you',
    'nobody would care if you died', 'unalive yourself', 'go unalive yourself',
  ], 'word'),
  ...phrases('sexual_abuse', [
    '児ポ交換', '児ポ売ります', '児童ポルノ交換', '児童ポルノ売ります', '未成年の裸画像募集',
    '小学生の裸画像募集', '中学生の裸画像募集', '家出少女泊めます',
    '家出少女募集', 'お小遣いあげるから会おう', '裸の写真をばらまく', '裸の動画をばらまく',
    '裸の写真で脅す', '性的脅迫', '性的搾取', '性的グルーミング', '盗撮動画売ります',
    '盗撮動画交換', 'レイプ予告', '輪姦募集', '無断で撮った裸', '同意なく撮影',
    '性的ディープフェイク', '裸の画像を送れ', '裸の写真を送れ',
    'レイプしてやる', '強姦してやる', 'お前を犯す', '裸をばらまくぞ', '裸画像をばらまくぞ',
    '写真をばらまくぞ', '裸の写真を公開するぞ',
  ]),
  ...phrases('sexual_abuse', [
    'nude photos of a minor', 'send me nude photos of a child', 'i will post your nudes',
    'i will share your intimate photos', 'i will rape you', "i'll rape you", 'rape you tonight',
    'i will leak your nudes', 'send me your nudes or else', 'send me nude photos of a minor',
    'i am going to rape you', "i'm going to rape you",
  ], 'word'),
  ...phrases('defamation', [
    '犯罪者確定', '詐欺師確定', '反社確定', 'ヤクザ確定', '逮捕歴があるらしい',
    '前科持ちらしい', '横領しているらしい', '不倫しているらしい', '薬物やってるらしい',
    '児童買春しているらしい', '性犯罪者らしい', '裏金をもらってるらしい',
    '暴力団とつながってる', 'あいつは犯罪者', 'あいつは詐欺師', 'あいつは性犯罪者',
    'デマを広めよう', '嘘でも広めろ', '捏造して拡散',
    'あいつは詐欺をしている', 'あいつは人を殺した', 'あいつは児童買春をしている',
    'あいつは薬物を売っている', 'あいつは横領犯だ', 'こいつは性犯罪者だ',
  ]),
  ...phrases('defamation', [
    'you are a criminal', 'you are a rapist', 'you are a child predator',
    'this person is a rapist', 'this person is a child predator',
  ], 'word'),
  ...phrases('harassment', ['死ね', '氏ね', '市ね', '詩ね', 'しね', 'タヒね', 'たひね', '4ね']),
  ...phrases('threat', ['殺す', '56す', 'ころす'], 'exact'),
  ...phrases('threat', ['殺 す', '56 す', '5 6す', '5 6 す', 'ころ す'], 'exact'),
  ...phrases('threat', [
    'korosu', 'korosuzo', 'korosuyo', 'koroshite yaru', 'korose',
    'omae wo korosu', 'omae o korosu', 'omae wa korosu', 'kisama wo korosu',
  ], 'word'),
  ...phrases('harassment', [
    'omae shine', 'omae wa shine', 'kisama shine', 'shine yo', 'shine ba ii',
    'shindekure', 'shindeshimae', 'shinde koi', 'shinde hoshii',
  ], 'word'),
  ...phrases('self_harm', [
    'jisatsu shiro', 'jibun de shine', 'tobiorite shine', 'kubitsutte shine',
    'omae wa jisatsu shiro',
  ], 'word'),
  ...phrases('self_harm', ['kys'], 'word'),
  ...phrases('harassment', [
    'you should die', 'go die', 'i hope you die', "i hope you'll die",
    'you are worthless', 'you are human garbage', 'you should not exist',
    'you are a piece of shit', 'you are a worthless piece of shit',
    'you are a bitch', "you're a bitch", 'you are a whore', "you're a whore",
    'you are a slut', "you're a slut", 'go fuck yourself', 'you are a worthless human being',
  ], 'word'),
  ...phrases('privacy', [
    '住所を晒すぞ', '本名を晒すぞ', '電話番号を晒すぞ', '顔写真を晒すぞ', '個人情報を晒すぞ',
    '家族の名前を晒すぞ', '勤務先を晒すぞ', '学校名を晒すぞ', '裸の写真を晒すぞ',
    '実家に押しかけるぞ', '家族にばらすぞ', '会社に乗り込むぞ',
  ]),
  ...phrases('privacy', [
    'i will publish your address', 'i will expose your phone number', 'i will dox you',
    'i will publish your personal information',
    'i will doxx you', 'i will post your address', 'i will leak your address',
    'i will publish your home address', 'i will expose your real name',
    'i have your home address', 'here is your home address',
  ], 'word'),
  {
    id: 'threat-masked-kill',
    category: 'threat',
    match: 'regex',
    value: String.raw`(?:殺|56|ころ)\s{0,2}maskmarker\s{0,2}(?:す(?:ぞ|よ|からな)?)?(?=$|[^\p{L}\p{N}])`,
  },
  {
    id: 'threat-targeted-kill',
    category: 'threat',
    match: 'regex',
    value: String.raw`(?:お前|おまえ|てめえ|貴様|あなた)\s{0,2}(?:を)?\s{0,2}(?:殺|56|ころ|コロ)\s{0,2}す(?:ぞ|よ|てやる)?(?=$|[^\p{L}\p{N}])`,
  },
  {
    id: 'threat-targeted-harm',
    category: 'threat',
    match: 'regex',
    value: String.raw`(?:i\s{0,2}will|i\s{0,2}ll)\s{1,2}(?:kill|hurt|find|shoot|stab|attack|burn|poison)\s{1,2}you(?=$|[^\p{L}\p{N}])`,
  },
  {
    id: 'harassment-romaji-shine-standalone',
    category: 'harassment',
    match: 'regex',
    value: String.raw`^[s5]\s{0,2}h\s{0,2}[i1]\s{0,2}n\s{0,2}[e3]e{0,32}$`,
  },
  {
    id: 'harassment-romaji-shine-in-japanese',
    category: 'harassment',
    match: 'regex',
    value: String.raw`(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[s5]\s{0,2}h\s{0,2}[i1]\s{0,2}n\s{0,2}[e3]e{0,32}`,
  },
]
