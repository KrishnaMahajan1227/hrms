function breakDuration(breaks=[],clockIn,clockOut){
 if(!clockIn||!clockOut)return 0;
 const start=+new Date(clockIn),end=+new Date(clockOut);
 const ranges=breaks.map(b=>[Math.max(start,+new Date(b.start)),Math.min(end,b.end?+new Date(b.end):end)]).filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a).sort((a,b)=>a[0]-b[0]);
 let total=0,until=start;
 for(const [a,b] of ranges){if(b>until){total+=b-Math.max(a,until);until=b;}}
 return total/60000;
}
const netHours=(clockIn,clockOut,breaks=[])=>clockIn&&clockOut?Math.max(0,(+new Date(clockOut)-+new Date(clockIn))/3600000-breakDuration(breaks,clockIn,clockOut)/60):0;
module.exports={breakDuration,netHours};
