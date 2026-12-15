import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingMessageTemplate } from '../lib/bookingMessage.ts';

test('first booking keeps the introduction for the selected focus', () => {
  assert.equal(
    bookingMessageTemplate('General', 'MGT 300', 'Landon', false),
    "Hey, I'm Landon! Looking forward to working through MGT 300 with you.",
  );
  assert.equal(
    bookingMessageTemplate('Finish HW', 'MGT 300', 'Landon', false),
    "Hey, I'm Landon! I look forward to going over my homework for MGT 300 with you.",
  );
  assert.equal(
    bookingMessageTemplate('Exam Study', 'MGT 300', 'Landon', false),
    "Hey, I'm Landon! I'd love your help preparing for an upcoming MGT 300 exam — hoping to feel solid on the key topics.",
  );
});

test('repeat booking uses the selected course and absolute campus time and date', () => {
  assert.equal(
    bookingMessageTemplate('Exam Study', 'MGT 300', 'Landon', true, '2026-07-16T00:45:00.000Z'),
    "Hi, I'm looking for tutoring in MGT 300, hope this time works 7:45 PM CT on Wed, Jul 15.",
  );
  assert.equal(
    bookingMessageTemplate('General', 'MATH 125', 'Landon', true, '2026-11-02T06:31:00.000Z'),
    "Hi, I'm looking for tutoring in MATH 125, hope this time works 12:31 AM CT on Mon, Nov 2.",
  );
});

test('waits for the focus, booking history, and (for repeats) the selected time', () => {
  assert.equal(bookingMessageTemplate(null, 'MGT 300', 'Landon', false), '');
  assert.equal(bookingMessageTemplate('General', 'MGT 300', 'Landon', null), '');
  assert.equal(bookingMessageTemplate('General', 'MGT 300', 'Landon', true), '');
});
