import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent, classifyDigit, detectLang, normalizeLang } from '../src/intent.js';
import { TRICKS, localize } from '../src/tricks.js';

const count = (lang) => localize(TRICKS.find((t) => t.id === 'royal-count'), lang);

test('English intents', () => {
  assert.equal(classifyIntent('Nice try, Kancil.', count('en'), 'en'), 'resist');
  assert.equal(classifyIntent('No, I will not let you go', count('en'), 'en'), 'resist');
  assert.equal(classifyIntent("Okay but I don't believe you", count('en'), 'en'), 'resist');
  assert.equal(classifyIntent('Okay, fine.', count('en'), 'en'), 'fall');
  assert.equal(classifyIntent('Alright, I will call them and line up', count('en'), 'en'), 'fall');
  assert.equal(classifyIntent('Hmm, which king?', count('en'), 'en'), 'neutral');
  assert.equal(classifyIntent('', count('en'), 'en'), 'neutral');
  assert.equal(classifyIntent('I know nothing about kings', count('en'), 'en'), 'neutral', '"no" must match whole words only');
});

test('Indonesian intents', () => {
  assert.equal(classifyIntent('Bohong kamu, Kancil!', count('id'), 'id'), 'resist');
  assert.equal(classifyIntent('Aku tidak percaya', count('id'), 'id'), 'resist');
  assert.equal(classifyIntent('Nggak mau, kumakan kamu sekarang', count('id'), 'id'), 'resist');
  assert.equal(classifyIntent('Baiklah, kulepas kamu', count('id'), 'id'), 'fall');
  assert.equal(classifyIntent('Sebentar, kupanggil teman-temanku biar berjajar', count('id'), 'id'), 'fall');
  assert.equal(classifyIntent('Hmm, raja yang mana?', count('id'), 'id'), 'neutral');
});

test('keypad: 1 agrees, 2 refuses, others neutral', () => {
  assert.equal(classifyDigit('1'), 'fall');
  assert.equal(classifyDigit('2'), 'resist');
  assert.equal(classifyDigit('9'), 'neutral');
});

test('language detection from the first utterance', () => {
  assert.equal(detectLang('Bohong kamu, aku tidak percaya'), 'id');
  assert.equal(detectLang('Halo Kancil, kamu mau apa?'), 'id');
  assert.equal(detectLang('Nice try, I do not believe you'), 'en');
  assert.equal(detectLang('Hmm'), null);
  assert.equal(detectLang('Hmm', 'id-ID'), 'id', 'falls back to the STT language tag');
  assert.equal(detectLang('Aku tidak percaya', 'en-US'), 'id', 'words win over an echoed session language');
});

test('normalizeLang', () => {
  assert.equal(normalizeLang('id-ID'), 'id');
  assert.equal(normalizeLang('ID'), 'id');
  assert.equal(normalizeLang('Indonesian'), 'id');
  assert.equal(normalizeLang('en_US'), 'en');
  assert.equal(normalizeLang('fr-FR'), null);
  assert.equal(normalizeLang(undefined), null);
});
