import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { AppError } from '../lib/errors.js';

export async function sendToCore(op, fields = {}, opts = {}) {
  const socketPath = process.env.CORE_SOCKET || '/tmp/campusbook.sock';
  const timeoutMs =
    opts.timeoutMs ?? (Number(process.env.CORE_TIMEOUT_MS) || 3000);

  const id = randomUUID();

  const request = {
    ...fields,
    id,
    op,
  };

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ path: socketPath });

    let buffer = '';
    let settled = false;

    function fail(message) {
      if (settled) return;

      settled = true;
      socket.destroy();
      reject(new AppError('CORE_UNAVAILABLE', 503, message));
    }

    function succeed(reply) {
      if (settled) return;

      settled = true;
      socket.destroy();
      resolve(reply);
    }

    socket.setTimeout(timeoutMs);

    socket.on('connect', () => {
      socket.write(`${JSON.stringify(request)}\n`);
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString();

      const newlineIndex = buffer.indexOf('\n');

      if (newlineIndex === -1) return;

      const responseLine = buffer.slice(0, newlineIndex).trim();

      try {
        const reply = JSON.parse(responseLine);

        if (
          !reply ||
          typeof reply !== 'object' ||
          Array.isArray(reply) ||
          reply.id !== id ||
          typeof reply.ok !== 'boolean'
        ) {
          fail('Core returned an invalid response');
          return;
        }

        succeed(reply);
      } catch {
        fail('Core returned malformed JSON');
      }
    });

    socket.on('timeout', () => {
      fail('Core request timed out');
    });

    socket.on('error', () => {
      fail('Could not connect to Core');
    });

    socket.on('end', () => {
      if (!settled) {
        fail('Core closed the connection before replying');
      }
    });
  });
}
