/** 규칙대로 바뀌지 않는 낱말이에요. 한 줄에 있는 것은 서로 바꿔 말해도 같은 표현이에요. */
const SAME_WORD = `
be am is are was were been being 'm 's 're
have has had having
do does did done doing
go goes went gone going
ace aces aced acing
age ages aged aging
beat beats beaten beating
become becomes became becoming
begin begins began begun beginning
bite bites bit bitten biting
blow blows blew blown blowing
break breaks broke broken breaking
bring brings brought bringing
build builds built building
buy buys bought buying
catch catches caught catching
choose chooses chose chosen choosing
come comes came coming
cry cries cried crying
deal deals dealt dealing
die dies died dying
draw draws drew drawn drawing
drink drinks drank drunk drinking
drive drives drove driven driving
dry dries dried drying
eat eats ate eaten eating
fall falls fell fallen falling
feel feels felt feeling
fight fights fought fighting
find finds found finding
fly flies flew flown flying
forget forgets forgot forgotten forgetting
freeze freezes froze frozen freezing
fry fries fried frying
get gets got gotten getting
give gives gave given giving
grow grows grew grown growing
hang hangs hung hanging
hear hears heard hearing
hide hides hid hidden hiding
hold holds held holding
keep keeps kept keeping
know knows knew known knowing
leave leaves left leaving
lie lies lied lay lain lying
lose loses lost losing
make makes made making
mean means meant meaning
meet meets met meeting
owe owes owed owing
pay pays paid paying
ride rides rode ridden riding
rise rises rose risen rising
run runs ran running
say says said saying
see sees saw seen seeing
sell sells sold selling
send sends sent sending
shake shakes shook shaken shaking
sing sings sang sung singing
sit sits sat sitting
sleep sleeps slept sleeping
speak speaks spoke spoken speaking
spend spends spent spending
stand stands stood standing
steal steals stole stolen stealing
stick sticks stuck sticking
take takes took taken taking
teach teaches taught teaching
tell tells told telling
think thinks thought thinking
throw throws threw thrown throwing
tie ties tied tying
try tries tried trying
use uses used using
wake wakes woke woken waking
wear wears wore worn wearing
win wins won winning
write writes wrote written writing
my your his her our their
me you him her us them
myself yourself himself herself ourselves yourselves themselves
`
  .trim()
  .split("\n")
  .map((line) => line.split(" "));

/** "get on my nerves"를 "got on her nerves"라고도 해요. 이 낱말이 바뀐 모양까지 찾는 정규식이에요. */
export function anyFormOf(word: string): string {
  const same = SAME_WORD.filter((forms) => forms.includes(word.toLowerCase())).flat();
  if (same.length > 0) return `(?:${same.join("|")})`;
  if (word.length < 3) return word;
  const stem = word
    .replace(/([bdgmnprt])\1(?:ed|ing)$/i, "$1")
    .replace(/(?:ies|ied|ing|ed|es|s|e|(?<=[^aeiou])y)$/i, "");
  if (stem.length < 3) return `${word}(?:s|ed|ing)?`;
  return `${stem}${stem.at(-1)}?(?:s|es|ed|ing|e|y|ies|ied|ying)?`;
}
