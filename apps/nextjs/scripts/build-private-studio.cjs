const fs=require("node:fs"),path=require("node:path"),esbuild=require("esbuild");
const root=path.join(__dirname,"../private-studio");
const out=path.join(__dirname,"../src/lib/private-reports/assets");
const files="report premium landscape final screens territory history ask studio presentation adaptive ../src/components/onebox-beacon overview".split(" ");
const css=files.map(f=>fs.readFileSync(path.join(root,f+".css"),"utf8")).join("\n");
fs.writeFileSync(path.join(out,"premium.css"),css);
esbuild.buildSync({entryPoints:[path.join(root,"report.jsx")],bundle:true,outfile:path.join(out,"premium.js"),
 minify:true,platform:"browser",define:{"process.env.NODE_ENV":'"production"'},target:["chrome105","safari16"]});
