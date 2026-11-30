import assert from 'node:assert/strict';
import test from 'node:test';
import {createSessionClock, formatSessionTime, formatTabTitle} from '../public/session-clock.mjs';

function setup(onComplete) {
  let currentTime = 0;
  const clock = createSessionClock({now: () => currentTime, onComplete});
  return {clock, advance: (milliseconds) => { currentTime += milliseconds; }};
}

test('countdown preserves the remaining time across pause and resume', () => {
  const {clock, advance} = setup();
  assert.equal(clock.read().seconds, 1500);
  clock.start();
  advance(1600);
  clock.pause();
  advance(60000);
  assert.equal(clock.read().seconds, 1499);
  clock.start();
  advance(2400);
  assert.equal(clock.read().seconds, 1496);
});

test('a delayed countdown update reaches zero and completes once', () => {
  let completions = 0;
  const {clock, advance} = setup(() => { completions += 1; });
  clock.setDuration(1);
  clock.start();
  advance(75000);
  assert.deepEqual(clock.read(), {
    mode: 'countdown', status: 'finished', seconds: 0, elapsedMs: 60000, durationMs: 60000,
  });
  clock.read();
  clock.pause();
  assert.equal(completions, 1);
  clock.start();
  assert.equal(clock.read().seconds, 60);
  advance(60000);
  clock.read();
  assert.equal(completions, 2);
});

test('completion reports how late the finished countdown was observed', () => {
  const events = [];
  const {clock, advance} = setup((event) => events.push(event));
  clock.setDuration(1);
  clock.start();
  advance(63000);
  clock.read();
  clock.read();
  assert.deepEqual(events, [{lateByMs: 3000}]);
});

test('stopwatch counts only running time and resets to zero', () => {
  const {clock, advance} = setup();
  clock.setMode('stopwatch');
  clock.start();
  advance(3900);
  assert.equal(clock.read().seconds, 3);
  clock.pause();
  advance(10000);
  assert.equal(clock.read().seconds, 3);
  clock.start();
  clock.start();
  advance(1200);
  assert.equal(clock.read().seconds, 5);
  clock.reset();
  assert.equal(clock.read().seconds, 0);
  assert.equal(clock.read().status, 'idle');
});

test('switching modes restores the chosen countdown without carrying elapsed time', () => {
  const {clock, advance} = setup();
  clock.setDuration(45);
  clock.start();
  advance(30000);
  clock.setMode('stopwatch');
  assert.equal(clock.read().seconds, 0);
  clock.setMode('countdown');
  assert.equal(clock.read().seconds, 2700);
  assert.equal(clock.read().status, 'idle');
});

test('invalid custom durations leave the active session intact', () => {
  const {clock, advance} = setup();
  clock.start();
  advance(1000);
  for (const minutes of [0, -1, 0.5, 721, NaN, Infinity]) {
    assert.equal(clock.setDuration(minutes), false);
  }
  assert.equal(clock.read().seconds, 1499);
  assert.equal(clock.read().status, 'running');
});

test('countdown accepts both ends of the supported whole-minute range', () => {
  const {clock} = setup();
  assert.equal(clock.setDuration(1), true);
  assert.equal(clock.read().seconds, 60);
  assert.equal(clock.setDuration(720), true);
  assert.equal(clock.read().seconds, 43200);
});

test('the tab title follows the visible clock throughout a session', () => {
  const rows = [
    ['countdown', 'idle', 1500, 'Undertone'],
    ['countdown', 'running', 1499, '24:59 | Undertone'],
    ['stopwatch', 'running', 72, '01:12 | Undertone'],
    ['stopwatch', 'running', 3601, '1:00:01 | Undertone'],
    ['countdown', 'paused', 61, '01:01 (Paused) | Undertone'],
    ['countdown', 'finished', 0, '00:00 (Done) | Undertone'],
  ];
  for (const [mode, status, seconds, title] of rows) {
    assert.equal(formatTabTitle(formatSessionTime({mode, seconds}), status), title);
  }
});

test('countdowns up to 99 minutes keep the familiar minute display', () => {
  assert.equal(formatSessionTime({mode: 'countdown', seconds: 3600}), '60:00');
  assert.equal(formatSessionTime({mode: 'countdown', seconds: 6000}), '1:40:00');
});
