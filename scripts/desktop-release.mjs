// Shared by local builds and GitHub Actions. Publication is a separate step.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync,chmodSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const src=join(root,"src-tauri");
const read=file=>readFileSync(file,"utf8").trim();
const version=read(join(src,"Cargo.toml")).match(/^version = "(\d+\.\d+\.\d+)"$/m)?.[1];
if (!version) throw Error("Expected a stable desktop version");
const output=join(root,".focus","releases","v"+version);
const name="focus-linux-x86_64";
const artifact=join(output,name);
const binary=join(src,"target","release","focus-desktop");
const config=JSON.parse(read(join(src,"tauri.conf.json")));
const keyFile=join(homedir(),".tauri","focus-desktop.key");
const plugin=config.plugins.updater;
const target="linux-x86_64-native";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");

function validatedBuild(path=binary){
  const bytes=readFileSync(path);
  if (!plugin.requireSignedVersion || plugin.allowDowngrades || !plugin.pubkey ||
      sha(plugin.pubkey)!=="d70787427b5c55aa260cd90a5329544e456cc171d9a2f9474cf05f3d2187e152" ||
      !bytes.includes(plugin.pubkey)) {
    throw Error("Unexpected signing configuration");
  }
  if (bytes.subarray(0,7).toString("hex")!=="7f454c46020101" ||
      bytes.readUInt16LE(18)!==62 || !bytes.includes(target)) throw Error("Unexpected update target");
  if (!bytes.includes("https://github.com/solk3lly/focus/releases/latest/download/latest.json")) {
    throw Error("The release channel does not match this app");
  }
  for (const marker of [homedir()+"/","BEGIN PRIVATE KEY","TAURI_SIGNING_PRIVATE_KEY=","postgresql://","PGDMP\x01"]) {
    if (bytes.includes(marker)) throw Error("Review the release binary for private data or local paths");
  }
  return bytes;
}

const action=process.argv[2];
if (action==="stage") {
  const bytes=validatedBuild();
  mkdirSync(output,{recursive:true,mode:0o700});
  if (existsSync(artifact) && !readFileSync(artifact).equals(bytes)) {
    throw Error("A different build is already staged for this version");
  }
  if (!existsSync(artifact)) writeFileSync(artifact,bytes,{flag:"wx",mode:0o755});
  chmodSync(artifact,0o755);
  console.log("Staged",version,name,sha(bytes));
} else if (action==="sign") {
  if (!process.stdin.isTTY) throw Error("Run signing in a private interactive terminal");
  if (read(keyFile+".pub")!==plugin.pubkey) throw Error("Unexpected local key");
  if (!readFileSync(artifact).equals(validatedBuild())) throw Error("Build changed");
  if (existsSync(artifact+".sig")) throw Error("Already signed");
  const cli=join(root,".focus","release-tools","node_modules","@tauri-apps","cli","tauri.js");
  console.log("Focus Desktop v"+version+" · "+target);
  // The signer gets its password only in the child environment, never in argv.
  const prompt=String.raw`
    set +x
    ulimit -c 0
    while true; do
      IFS= read -rs -p "Kata sandi kunci Focus (Enter kosong untuk batal)  " password </dev/tty || exit 1
      printf '\n'
      [[ -n "$password" ]] || exit 1
      if TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$password" "$@"; then
        unset password
        exit 0
      fi
      unset password
      printf 'Penandatanganan gagal. Periksa pesan di atas sebelum mencoba lagi.\n'
    done
  `;
  execFileSync("/usr/bin/bash",["--noprofile","--norc","-c",prompt,"focus-signer",
    process.execPath,cli,"signer","sign","--private-key-path",keyFile,
    "--app-version",version,name],{cwd:output,stdio:"inherit",
    env:{PATH:process.env.PATH,HOME:homedir(),TERM:process.env.TERM,LANG:process.env.LANG}});
  if (!existsSync(artifact+".sig")) throw Error("Signature missing");
} else if (action==="manifest") {
  const bytes=validatedBuild(artifact);
  if (existsSync(binary) && !readFileSync(binary).equals(bytes)) throw Error("Build changed");
  const signature=read(artifact+".sig");
  const comment=Buffer.from(signature,"base64").toString("utf8").split("\n")[2];
  if (!comment?.split("\t").includes("version:"+version)) {
    throw Error("A version-bound Tauri signature is required");
  }
  const data={
    version,
    notes:"Focus Desktop "+version+" for Linux x86-64. After installing, choose Restart now in Settings. On versions before 0.1.3, choose Quit Focus from the tray and reopen Focus Desktop.",
    platforms:{[target]:{
      url:"https://github.com/solk3lly/focus/releases/download/v"+version+"/"+name, signature
    }}
  };
  writeFileSync(join(output,"latest.json"),JSON.stringify(data,null,2)+"\n");
  console.log("Manifest ready for verification",version,sha(bytes));
} else {
  throw Error("Select stage, sign or manifest");
}
