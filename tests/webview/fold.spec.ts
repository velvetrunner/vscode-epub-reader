import { expect, test } from '@playwright/test';
import { find, fold, foldQuery } from '../../src/webview/fold';

const matches = (text: string, query: string) => [...find(fold(text), foldQuery(query))].map(({ start, end }) => text.slice(start, end));

const cases: [name: string, text: string, query: string, expected: string[]][] = [
  ['either case', 'Витоша и ВИТОША', 'витоша', ['Витоша', 'ВИТОША']],
  ['и is not й', 'мои мой', 'мои', ['мои']],
  ['й written as two signs', 'мои\u0306 и мой', 'мой', ['мои\u0306', 'мой']],
  ['a stressed vowel is another letter', 'въ\u0301лна вълна', 'вълна', ['вълна']],
  ['m is not ṃ', 'Śiṃśapa', 'śim', []],
  ['ṃ in either form', 'S\u0301im\u0323s\u0301apa Śiṃśapa', 'śiṃśa', ['S\u0301im\u0323s\u0301a', 'Śiṃśa']],
  ['spaces and line breaks', 'железният\n   път\u00A0към', 'железният път към', ['железният\n   път\u00A0към']],
  ['not across paragraphs', 'край\u2029ново', 'край ново', []],
  ['soft hyphen', 'желез\u00ADният', 'железният', ['желез\u00ADният']],
  ['quotes and hyphens', 'l’eau ‑ “x”', 'l\'eau - "x"', ['l’eau ‑ “x”']],
  ['no overlap', 'aaaa', 'aa', ['aa', 'aa']],
  ['क in कि and क्ष', 'कि क्ष क', 'क', ['क']],
  ['a half of a conjunct', 'क्षेत्रे', 'त्', []],
  ['the start of a conjunct', 'धर्मक्षेत्रे', 'धर्मक्', []],
  ['the end of a conjunct', 'क्षेत्रे', 'षेत्रे', []],
  ['a whole word', 'धर्मक्षेत्रे कुरुक्षेत्रे', 'क्षेत्रे', ['क्षेत्रे', 'क्षेत्रे']],
  ['joiners', 'क्\u200Dष क्\u200Cष क्ष', 'क्ष', ['क्\u200Dष', 'क्\u200Cष', 'क्ष']],
  ['Vedic accents', 'अ॒ग्निमी॑ळे', 'अग्निमीळे', ['अ॒ग्निमी॑ळे']],
  ['Vedic accents in the query', 'अग्निमीळे', 'अ॒ग्निमी॑ळे', ['अग्निमीळे']],
  ['an accent between a virama and its consonant', 'क्\u0951ष', 'क्', []],
  ['the visarga stays with its akshara', 'रामः रामं रामेण राम', 'राम', ['रामः', 'रामं', 'राम']],
  ['a visarga in the query counts', 'रामः राम', 'रामः', ['रामः']],
  ['nukta in either form', '\u0958लम क\u093Cलम', 'क़लम', ['\u0958लम', 'क\u093Cलम']],
  ['Bengali', 'ক্ষ ক', 'ক', ['ক']],
  ['Kannada', 'ಕ್ಷ ಕ', 'ಕ', ['ಕ']],
  ['Kannada, half', 'ಕ್ಷೇತ್ರ', 'ಕ್', []],
  ['Telugu', 'క్షేత్రం', 'క్షే', ['క్షే']],
  ['Malayalam', 'ക്ഷേത്രം', 'ക്', []],
  ['Tamil conjunct', 'பக்ஷி', 'பக்', []],
  ['Tamil pulli', 'அக்கா', 'அக்', ['அக்']],
  ['Tamil ஸ்ரீ', 'ஸ்ரீ', 'ஸ்', []],
  ['Sinhala conjunct', 'ක්\u200Dෂ', 'ක්', []],
  ['Sinhala without a joiner', 'ක්ෂ', 'ක්', ['ක්']],
  ['Gurmukhi', 'ਪ੍ਰੇਮ', 'ਪ੍', []],
  ['Grantha', '\u{11315}\u{1134D}\u{11337}', '\u{11315}\u{1134D}', []],
  ['an emoji of several people', '👨‍👩‍👧 👨', '👨', ['👨']],
  ['Greek final sigma', 'λόγος', 'ΛΌΓΟΣ', ['λόγος']],
  ['nothing', 'текст', '   ', []],
];
for (const [name, text, query, expected] of cases) {
  test(`search: ${name}`, () => {
    expect(matches(text, query)).toEqual(expected);
  });
}
