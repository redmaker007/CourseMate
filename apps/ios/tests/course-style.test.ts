import assert from 'node:assert/strict';
import { test } from 'node:test';

import { courseColor, personColor, shortCourseCode } from '../src/student/course-style.ts';

test('课号缩写与网页版一致', () => {
  assert.equal(shortCourseCode('COMPSCI 300'), 'COMP 300');
  assert.equal(shortCourseCode('PSYCH 202'), 'PSYC 202');
  assert.equal(shortCourseCode('math  340'), 'MATH 340');
  assert.equal(shortCourseCode('  ECON101  '), 'ECON10');
});

test('课程色按加入顺序 8 色循环，无效下标退回第一种', () => {
  assert.equal(courseColor(0).bg, '#6366f1');
  assert.equal(courseColor(1).bg, '#38bdf8');
  assert.equal(courseColor(8).bg, courseColor(0).bg);
  assert.equal(courseColor(-1).bg, '#6366f1');
  assert.equal(courseColor(Number.NaN).bg, '#6366f1');
});

test('同一个名字总是同一种头像色', () => {
  assert.equal(personColor('小林'), personColor('小林'));
  assert.match(personColor(''), /^#[0-9a-f]{6}$/);
});
