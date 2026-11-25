import { resolve } from 'node:path';
import { startWorkspace } from './server.js';
import { InputError } from './model.js';

const linked = process.env.GOALTRACE_PARENT_PIPE === '1';

function openError(error) {
  if (error instanceof InputError) return error.message;
  if (error instanceof SyntaxError) return '工作区内容无法读取。请选择另一份文件或可用的备份。';
  const sqliteCode = error.errcode & 255;
  if (sqliteCode === 26) return '所选文件不是可读取的 GoalTrace 工作区。请选择有效的 .goaltrace 文件。';
  if (sqliteCode === 11) return '工作区数据库已损坏。请选择另一份文件或可用的备份。';
  if (sqliteCode === 5 || sqliteCode === 6) return '工作区正在被占用。请关闭使用同一文件的窗口后重试。';
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code) || sqliteCode === 8 || sqliteCode === 14) {
    return '无法读写所选位置。请检查文件和目录权限，或选择可写的目录。';
  }
  if (error.code === 'ENOENT') return '工作区的目录不存在。请重新选择目录。';
  if (error.code === 'EISDIR') return '选择的是目录。请用「选择工作区目录」，或直接选择 .goaltrace 文件。';
  if (error.code === 'EADDRINUSE') return '本机端口已被占用。请关闭其他使用该端口的进程，或更换端口。';
  return '无法打开工作区。请检查数据文件及目录能否读写，或选择另一处位置。';
}

const [filename, portText] = process.argv.slice(2);
const port = portText === undefined ? 0 : Number(portText);
if (!filename || !Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('用法：npm start -- "/数据目录/个人工作区.goaltrace" [端口]');
  process.exitCode = 1;
} else {
  try {
    const running = await startWorkspace({ filename: resolve(filename), port });
    console.log(linked ? running.address : 'GoalTrace 已启动，在本机浏览器打开 ' + running.address);
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      if (linked) process.stdin.pause();
      try { await running.close(); }
      catch { process.exitCode = 1; }
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (linked) {
      process.stdin.once('end', stop);
      process.stdin.resume();
    }
  } catch (error) {
    const message = openError(error);
    if (linked) console.log('ERROR ' + message);
    else console.error(message);
    process.exitCode = 1;
  }
}
