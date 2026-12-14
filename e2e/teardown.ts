import fs from "node:fs";

export default function teardown() {
  const dir = process.env.HIGHGROW_E2E_DIR;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}
