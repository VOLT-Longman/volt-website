import test from 'node:test';
import assert from 'node:assert/strict';
import { stripMarkupText, isBarePlaceholderText } from '../../scripts/lib/plain-text.mjs';
test('localization plain-text extraction strips markup deterministically and leaves no opening bracket', () => {
    assert.equal(stripMarkupText('alpha <b>beta</b> gamma'), 'alpha beta gamma');
    assert.equal(stripMarkupText('alpha <broken'), 'alpha broken');
    assert.equal(stripMarkupText('<a<b>text</b>'), 'text');
    assert.equal(stripMarkupText('literal 10 > 5'), 'literal 10 > 5');
    assert.ok(!stripMarkupText('x <'.repeat(20000)).includes('<'));
});
test('placeholder scanner preserves original meaning without overlapping whitespace repetition', () => {
    for (const value of ['{}', '  {Name|Value}\n {Other} ', '{line\nline}']) assert.equal(isBarePlaceholderText(value), true);
    for (const value of ['', ' ', '{broken', '{{nested}}', '{one} normal', '{one}'+' '.repeat(20000)+'x']) assert.equal(isBarePlaceholderText(value), false);
    assert.equal(isBarePlaceholderText('{x} '.repeat(10000)), true);
});
