const {pixelate}=require('../dist/pixel-import.js');
const assert=require('node:assert/strict');
function image(w,h,color){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set(color(x,y),(y*w+x)*4);return data;}
let result=pixelate(image(128,128,(x,y)=>x%2?[255,255,255,255]:[0,0,0,255]),128,128,2);
assert.equal(result.pixels.length,4096);
assert.deepEqual(result.palette,['#808080'],'Each 2×2 block is averaged, not sampled');
result=pixelate(image(65,65,(x,y)=>[x*3,y*3,(x+y)*2,255]),65,65,4);
assert.ok(result.pixels.every(Boolean),'Fractional source rectangles cover every target pixel');
assert.ok(result.palette.length<=4);
result=pixelate(image(128,128,(x,y)=>x%2?[0,0,0,0]:[255,0,0,255]),128,128,2);
assert.deepEqual(result.palette,['#ff0000'],'Transparent RGB does not darken the average');
result=pixelate(image(128,64,()=>[0,255,0,255]),128,64,2);
assert.equal(result.pixels[0],null);
assert.equal(result.pixels[16*64],'#00ff00');
assert.equal(result.pixels[48*64],null,'Wide images are centered without stretching');
assert.deepEqual(pixelate(image(2,2,()=>[255,0,255,0]),2,2).palette,[]);
assert.deepEqual(pixelate(image(1,1,()=>[12,34,56,255]),1,1,16).palette,['#0c2238']);
for(const count of [2,4,8,16]){
  const data=image(128,128,(x,y)=>[x*2,y*2,(x*y)%256,255]);
  result=pixelate(data,128,128,count);
  assert.ok(result.palette.length<=count);
  assert.equal(new Set(result.pixels.filter(Boolean)).size,result.palette.length);
  assert.deepEqual(result,pixelate(data,128,128,count),'Conversion is deterministic');
}
assert.throws(()=>pixelate(new Uint8ClampedArray(4),2,2));
console.log('PASS: block averages, fractional grouping, transparency, aspect ratio, palette bounds and deterministic conversion.');
