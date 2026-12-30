const fs=require('fs');const Q=__dirname+'/../../quellcode/src/';
module.exports=(g='')=>new Function(g+fs.readFileSync(Q+'angabenmodell.js','utf8')+fs.readFileSync(process.env.SRC||Q+'auswertung.js','utf8')+';return {Insight,FactModel}')();
