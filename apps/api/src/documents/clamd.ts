import { connect } from 'node:net';

export function scanWithClamd(content:Buffer,host:string,port:number):Promise<'clean'|'infected'> {
  return new Promise((resolve,reject)=>{
    const socket=connect({host,port});
    let settled=false;
    let reply='';
    const finish=(error?:Error,result?:'clean'|'infected')=>{
      if (settled) return;
      settled=true; socket.destroy();
      if (error) reject(error); else resolve(result!);
    };
    socket.setTimeout(20_000,()=>finish(new Error('ClamAV timeout')));
    socket.on('error',()=>finish(new Error('ClamAV unavailable')));
    socket.on('close',()=>{ if (!settled) finish(new Error('ClamAV closed without result')); });
    socket.on('connect',()=>{
      socket.write(Buffer.from('zINSTREAM\0'));
      for (let offset=0;offset<content.length;offset+=16_384) {
        const chunk=content.subarray(offset,Math.min(offset+16_384,content.length));
        const length=Buffer.allocUnsafe(4); length.writeUInt32BE(chunk.length);
        socket.write(length); socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on('data',(chunk:Buffer)=>{
      reply+=chunk.toString('utf8');
      if (reply.length>4096) return finish(new Error('ClamAV reply too long'));
      if (!reply.includes('\0')) return;
      const result=reply.split('\0',1)[0];
      if (result==='stream: OK') finish(undefined,'clean');
      else if (/^stream: .+ FOUND$/.test(result ?? '')) finish(undefined,'infected');
      else finish(new Error('ClamAV scan failed'));
    });
  });
}
