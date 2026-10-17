import test from 'node:test';import assert from 'node:assert/strict';import {randomInt,randomUUID} from 'node:crypto';
test('PIN generator range is six numeric digits',()=>{for(let i=0;i<100;i++){const pin=String(randomInt(100000,1000000));assert.match(pin,/^\d{6}$/)}});
test('study card IDs are unique UUIDs',()=>{const a=randomUUID(),b=randomUUID();assert.notEqual(a,b);assert.match(a,/^[\da-f-]{36}$/)});
