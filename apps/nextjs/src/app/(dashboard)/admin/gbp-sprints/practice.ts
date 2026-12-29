import { day, emptyWork, tasks, type Order, type Slot } from '@/lib/sprintWorkflow';

// These illustrative orders exist only in the component's practice state.
export function practiceOrders(now:number):Order[] {
  const ago=(days:number)=>new Date(now-days*day).toISOString();
  function sample(n:number, city:string, company:string, age?:number, finished=false):Slot {
    const w=emptyWork();
    const active=age!==undefined;
    const intake=company ? {
      business:company,query:'exterior house painters near me',services:'Exterior painting\nCabinet refinishing\nDeck staining',
      proof:'We wash the siding and prime bare spots. A foreman inspects the final coat with the homeowner.',
      areas:city+' and nearby communities. Homeowners and property managers.',access:true,city,website:'https://example.com',
      pageNotes:'Include a quote request on the hub and each service page.',
    } : null;
    if (active) {
      w.eligibility='eligible';w.reviews=48;
      w.owner='Brock';w.editedAt=ago(age);
      w.steps=['invite','access','categories','description','services','products','areas','city'];
      w.pages=[0,1];w.before={at:ago(age+2),top:11,ai:6,source:null};
      if (finished) {
        w.comparable=true;w.outside='none';w.after={at:ago(age-10),top:18,ai:8,source:null};
        w.pages=[0,1,2];w.steps=Object.keys(tasks) as typeof w.steps;
      }
    }
    return {slot:n,received:intake?ago((age??0)+3):'',intake,revision:0,history:[],work:w};
  }
  return [
    {reference:'SAMPLE-AGENCY',at:ago(23),email:'agency@example.com',count:5,cents:199700,payment:'',slots:[
      sample(1,'Lakeland','Orange Grove Painting',12.5),sample(2,'Tampa','Cypress House Painters',5),
      sample(3,'Orlando','Sawgrass Finishes'),sample(4,'Winter Haven','Lakeside Paint Works',16,true),sample(5,'',''),
    ]},
    {reference:'SAMPLE-SINGLE',at:ago(19),email:'owner@example.com',count:1,cents:49700,payment:'',slots:[
      sample(1,'Plant City','Sunrise Exterior Coatings',15),
    ]},
  ];
}
