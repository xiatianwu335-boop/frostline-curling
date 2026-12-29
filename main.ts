/**
 * Frostline Curling — make.fun 参赛打包入口。
 *
 * 这款冰壶游戏完全离线运行：game/ 里是自包含的静态页面，
 * 不联网、不拉外部资源，打包时只是把成品原样搬进输出目录，
 * 再交给 vendor 里的 buildDossier 生成 dossier.json 清单。
 *
 * 本地运行（Node 22 可直接执行 TypeScript，无需编译）：
 *   cd 到本文件所在目录，然后
 *   MAKEFUN_OUTPUT_DIR=/tmp/curling-out node main.ts
 * 不设置 MAKEFUN_OUTPUT_DIR 时，输出目录默认为 /output。
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildDossier, DossierError } from "./vendor/makefun-game.ts";

// 本文件所在目录即参赛包根目录，game/ 与 screenshots/ 都在它下面。
const packageRoot = path.dirname(fileURLToPath(import.meta.url));

const SCREENSHOT_BYTE_LIMIT = 262_144;
const SCREENSHOT_COUNT_RANGE = { min: 3, max: 4 } as const;

/** 校验游戏入口页存在，缺了就没法参赛，直接报错退出。 */
function requireGameEntry(): string {
  const entryPage = path.join(packageRoot, "game", "index.html");
  if (!existsSync(entryPage) || !statSync(entryPage).isFile()) {
    throw new Error(`找不到游戏入口页：${entryPage}`);
  }
  return path.join(packageRoot, "game");
}

/**
 * 校验截图目录：必须有 3–4 张，且每张不超过 262144 字节。
 * 返回排好序的截图文件名，方便成功日志里报数。
 */
function requireScreenshots(): { dir: string; files: string[] } {
  const dir = path.join(packageRoot, "screenshots");
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`找不到截图目录：${dir}`);
  }

  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();

  const { min, max } = SCREENSHOT_COUNT_RANGE;
  if (files.length < min || files.length > max) {
    throw new Error(`截图应为 ${min}–${max} 张，实际有 ${files.length} 张（${dir}）`);
  }

  for (const name of files) {
    const size = statSync(path.join(dir, name)).size;
    if (size > SCREENSHOT_BYTE_LIMIT) {
      throw new Error(
        `截图 ${name} 有 ${size} 字节，超过上限 ${SCREENSHOT_BYTE_LIMIT} 字节`,
      );
    }
  }

  return { dir, files };
}

/** 干净复制：先删掉输出目录里的旧同名目录，再整份拷过去，避免残留旧文件。 */
function copyFresh(sourceDir: string, targetDir: string): void {
  rmSync(targetDir, { recursive: true, force: true });
  cpSync(sourceDir, targetDir, { recursive: true });
}

async function main(): Promise<void> {
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

  const gameDir = requireGameEntry();
  const screenshots = requireScreenshots();

  mkdirSync(outputDir, { recursive: true });
  copyFresh(gameDir, path.join(outputDir, "game"));
  copyFresh(screenshots.dir, path.join(outputDir, "screenshots"));

  // make.fun 对参赛包的容量上限，交给 buildDossier 按此校验并写清单。
  const caps = {
    text_max_bytes: 163_840,
    screenshots: { max: 4, max_bytes: 262_144 },
    game_max_files: 993,
    game_max_bytes: 50_331_648,
    game_path_max_bytes: 1_000,
  };

  // buildDossier 返回 dossier.json 的内容字节，由入口负责落盘到输出目录。
  const dossier = await buildDossier(outputDir, caps);
  const dossierPath = path.join(outputDir, "dossier.json");
  if (dossier instanceof Uint8Array || typeof dossier === "string") {
    writeFileSync(dossierPath, dossier);
  } else if (dossier != null) {
    writeFileSync(dossierPath, `${JSON.stringify(dossier, null, 2)}\n`);
  }
  if (!existsSync(dossierPath)) {
    throw new Error(`buildDossier 未产出 dossier.json（${dossierPath}）`);
  }
  const dossierBytes = statSync(dossierPath).size;

  console.log("Frostline Curling 打包完成：");
  console.log(`  game/        -> ${path.join(outputDir, "game")}`);
  console.log(
    `  screenshots/ -> ${path.join(outputDir, "screenshots")}（${screenshots.files.length} 张：${screenshots.files.join(", ")}）`,
  );
  console.log(`  dossier.json -> ${dossierPath}（${dossierBytes} 字节）`);
}

main().catch((error: unknown) => {
  if (error instanceof DossierError) {
    console.error(`dossier 生成失败：${error.message}`);
  } else if (error instanceof Error) {
    console.error(`打包失败：${error.message}`);
  } else {
    console.error(`打包失败：${String(error)}`);
  }
  process.exit(1);
});
