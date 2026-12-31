import { spawn } from 'node:child_process'
import http from 'node:http'
http.createServer((req, res) => {
  console.log('client referer:', req.headers.referer)
  const p = spawn('build/ffmpeg/ffmpeg.exe', ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30', '-f', 'lavfi', '-i', 'sine', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-b:v', '4M', '-c:a', 'aac', '-f', 'mpegts', 'pipe:1'])
  res.writeHead(200, { 'content-type': 'video/mp2t' })
  p.stdout.pipe(res)
  req.on('close', () => p.kill())
}).listen(8099, '127.0.0.1')
