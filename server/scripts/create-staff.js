import readline from 'node:readline';
import { stdin, stdout } from 'node:process';
import { prisma } from '../src/database/prisma.js';
import { hashPassword, PASSWORD_MIN_LENGTH } from '../src/shared/password.js';

function ask(question) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

async function askPassword() {
  stdout.write('Password (hidden): ');
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  return new Promise((resolve) => {
    let password = '';

    function onData(char) {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(password);
      } else if (char === '\u0003') {
        process.exit(1);
      } else if (char === '\u007f') {
        password = password.slice(0, -1);
      } else {
        password += char;
      }
    }

    stdin.on('data', onData);
  });
}

try {
  const fullName = await ask('Full name: ');
  const email = (await ask('Email: ')).toLowerCase();
  const branchInput = await ask('Branch ID: ');
  const password = await askPassword();

  if (password.length < PASSWORD_MIN_LENGTH || password.length > 200) {
    throw new Error('Password must be between 12 and 200 characters.');
  }

  const branchId = Number(branchInput);

  if (!Number.isInteger(branchId) || branchId <= 0) {
    throw new Error('Invalid branch ID.');
  }

  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
  });

  if (!branch || !branch.active) {
    throw new Error('Branch does not exist or is inactive.');
  }

  const passwordHash = await hashPassword(password);

  const employee = await prisma.employee.create({
    data: {
      fullName,
      email,
      passwordHash,
      branchId,
      role: 'EMPLOYEE',
      active: true,
      mustChangePassword: true,
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      branchId: true,
      role: true,
    },
  });

  console.log('Staff created successfully:', employee);
} catch (error) {
  console.error('Failed to create staff:', error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
