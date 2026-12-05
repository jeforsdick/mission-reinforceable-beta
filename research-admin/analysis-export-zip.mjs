// Small dependency-free ZIP32 writer (STORE method, UTF-8 names, CRC32). No server upload.
const crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const bytesOf=(x)=>typeof x==='string'?new TextEncoder().encode(x):x;
function header(size){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
export function makeZip(entries){
 if(!Array.isArray(entries)||entries.length<1||entries.length>65535)throw Error('Invalid ZIP file count');
 const chunks=[],central=[],names=new Set();let offset=0,centralSize=0;
 for(const entry of entries){
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(entry.name)||names.has(entry.name))throw Error('Invalid or duplicate archive filename');
  names.add(entry.name);const name=bytesOf(entry.name),data=bytesOf(entry.content);
  if(!(data instanceof Uint8Array)||data.length>0xffffffff||offset+data.length+name.length+30>200000000)throw Error('Export exceeds safe ZIP size');
  const crc=crc32(data),local=header(30),v=local.view;
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);
  v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
  chunks.push(local.bytes,name,data);
  const cd=header(46),w=cd.view;w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,0x21,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);
  central.push(cd.bytes,name);centralSize+=46+name.length;offset+=30+name.length+data.length;
 }
 const end=header(22),v=end.view;v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
 const output=new Uint8Array(offset+centralSize+22);let at=0;for(const c of [...chunks,...central,end.bytes]){output.set(c,at);at+=c.length;}return output;
}
