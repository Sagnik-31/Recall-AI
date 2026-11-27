import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSchema } from '../lib/validation';

test('accepts a valid generation request and supplies defaults',()=>{
 const result=generateSchema.parse({title:'Cell biology',sourceText:'A'.repeat(100),type:'flashcards'});
 assert.equal(result.count,10);assert.equal(result.difficulty,'Medium');
});
test('rejects too little source text and unsupported difficulty',()=>{
 assert.equal(generateSchema.safeParse({title:'Notes',sourceText:'short',type:'notes'}).success,false);
 assert.equal(generateSchema.safeParse({title:'Notes',sourceText:'A'.repeat(100),type:'notes',difficulty:'Extreme'}).success,false);
});
