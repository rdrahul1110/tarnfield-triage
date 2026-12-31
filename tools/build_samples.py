import json, os, shutil, datetime as dt
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from pdf2image import convert_from_path
OUT='pack'; shutil.rmtree(OUT,ignore_errors=True)
D=dt.date
ASOF=D(2027,1,4)
rules=dict(as_of_for_demo=str(ASOF),states=["TX","FL","GA","NC","SC","TN","VA","OH","PA","IL"],
 business_types=dict(fits=["office","shop","bakery","restaurant","light manufacturing","non-hazardous storage"],
  review=["woodworking and furniture","bar","hotel","food processing","building contractor"],
  outside=["fireworks and explosives","chemical plant","nightclub","mining","waste and recycling"]),
 limits=dict(total_value=dict(fits_max=25e6,review_max=50e6),largest_building=dict(fits_max=10e6,review_max=20e6),
  claims_count_5y=dict(fits_max=2,review_max=4),claims_cost_5y=dict(fits_max=1e5,review_max=5e5),
  coast_miles=dict(review_at_or_below=10,note="never outside on location alone"),
  alcohol_share=dict(fits_max=.25,review_max=.5)),
 queue_points=dict(start_within_7_days=30,start_8_to_14_days=15,start_later=0,fits=30,review=15,no_result_yet=15,value_over_10m=20,value_10m_or_less_or_unknown=10,complete=20,incomplete=0))
def B(addr,city,st,zipc,val,yr,cons,spr,miles): return dict(addr=addr,city=city,state=st,zip=zipc,value=val,year=yr,cons=cons,spr=spr,miles=miles)
def C(d,line,desc,paid,res=0): return dict(date=d,line=line,desc=desc,paid=paid,res=res)
S=[
dict(id="S01",name="Maple & Rye Bakery Group LLC",owners="Helen Marsh, Tomas Okafor",type="bakery",desc="Retail bakeries with on-site baking and small cafe seating",
 start=D(2027,3,1),alc="No",share=0,close="6:00 pm",broker=("Priya Nolan","Lakeside Commercial Brokers"),
 b=[B("118 Orchard St","Lancaster","PA","17602",2400000,2004,"Masonry","Yes",85),B("42 Mill Rd","York","PA","17401",2100000,1998,"Masonry","Yes",80),B("905 Grant Ave","Akron","OH","44311",1700000,2011,"Steel frame","Yes",380)],
 c=[C(D(2023,5,9),"Property","Water damage from burst pipe",18400)],
 note="Please find attached a new submission for Maple & Rye Bakery Group. Three shops, well run, one small water claim in 2023 which has been fully repaired. They are looking for property and general liability from March 1. Everything should be here. Let me know if you need anything else."),
dict(id="S02",name="Harbor Lane Restaurants Inc",owners="Joanna Reyes",type="restaurant",desc="Family restaurants, table service",
 start=D(2027,2,15),alc="Yes",share=.18,close="11:00 pm",broker=("Marcus Dell","Peachtree Risk Partners"),
 b=[B("210 Ponce Pl","Atlanta","GA","30308",3200000,2009,"Steel frame","Yes",220),B("77 Station Sq","Decatur","GA","30030",None,2001,"Masonry","Yes",215),B("1450 Lake Dr","Marietta","GA","30060",2600000,1996,"Masonry","No",235),B("33 River Walk","Macon","GA","31201",None,1988,"Wood frame","No",150)],
 c=[C(D(2024,2,17),"Liability","Customer slipped on wet floor",14200),C(D(2025,10,3),"Property","Kitchen equipment fire, contained",37600)],
 note="New restaurant group for you. Four sites around Atlanta and Macon. The client is still getting a couple of the building figures together so the schedule is not quite finished, but I wanted to get this in front of you early. Cover needed from February 15."),
dict(id="S03",name="Northgate Office Supply Co",owners="Daniel Whitcombe, Rosa Whitcombe",type="shop",desc="Retail stores selling office supplies and stationery",
 start=D(2027,1,16),alc="No",share=0,close="8:00 pm",broker=("Ellen Foss","Foss & Hartley Insurance Services"),app_total=24000000,
 b=[B("600 Commerce Way","Nashville","TN","37210",8200000,2015,"Steel frame","Yes",380),B("18 Gallatin Pike","Nashville","TN","37206",6400000,2007,"Masonry","Yes",380),B("241 Market St","Knoxville","TN","37902",5100000,1999,"Masonry","Yes",290),B("909 Tryon Plaza","Charlotte","NC","28202",4300000,2012,"Steel frame","Yes",165),B("15 Patton Ave","Asheville","NC","28801",3500000,1994,"Masonry","No",230)],
 c=[C(D(2022,8,30),"Property","Roof leak, stock damaged",23700),C(D(2024,6,11),"Liability","Customer struck by falling display",17500)],
 note="Northgate is a steady retail account with stores in Tennessee and North Carolina. Total insured value is $24.0M. Current cover runs out on January 16 so a quick view would be appreciated."),
dict(id="S04",name="Palmetto Paper Goods LLC",owners="Grace Lindqvist",type="non-hazardous storage",desc="Storage and wholesale of paper cups, napkins and packaging",
 start=D(2027,4,1),alc="No",share=0,close="5:00 pm",broker=("Owen Tran","Lowcountry Commercial Insurance"),
 b=[B("3300 Causeway Rd","Mount Pleasant","SC","29464",7100000,2006,"Steel frame","Yes",4),B("81 Depot Ln","Columbia","SC","29201",4200000,1997,"Masonry","Yes",100),B("512 Freight St","Charlotte","NC","28206",3500000,2010,"Steel frame","Yes",165)],
 c=[C(D(2024,8,6),"Property","Wind damage to roof and loading door, Mount Pleasant",62000)],
 note="Attached is Palmetto Paper Goods, a wholesaler with three warehouses. They had a wind claim in 2024 and have since replaced the roof at that site. Renewal date is April 1 so there is time on this one."),
dict(id="S05",name="Brazos Fixture & Cabinet Co",owners="Walter Kemp, Lydia Kemp",type="woodworking and furniture",desc="Makes wooden shop fixtures and kitchen cabinets, with spray finishing",
 start=D(2027,2,1),alc="No",share=0,close="6:00 pm",broker=("Nina Castell","Castell Brokerage Group"),scan=True,
 b=[B("4400 Lumber Rd","Waco","TX","76705",6300000,1985,"Wood frame","No",185),B("120 Industrial Loop","Temple","TX","76504",3400000,1992,"Masonry","No",165),B("9 Showroom Ct","Austin","TX","78745",2200000,2014,"Steel frame","Yes",150)],
 c=[C(D(2020,6,12),"Property","Theft of tools",9500),C(D(2022,3,18),"Property","Fire in finishing room, dust ignition",286000),C(D(2022,11,2),"Liability","Visitor injured in workshop",24500),C(D(2023,7,21),"Property","Water damage to stock",31200),C(D(2024,8,9),"Property","Fire in spray booth",312400),C(D(2025,4,15),"Property","Theft of materials",18900),C(D(2026,9,30),"Liability","Damage to customer premises during delivery",12000,57000)],
 note="Brazos is a third generation family business. I know there has been some claims activity but the owners are committed to improving. The current insurer has said it will not be renewing. Hoping you can help from February 1."),
dict(id="S06",name="Copper Kettle Kitchen LLC",owners="Samuel Ortiz",type="restaurant",desc="Casual family dining, two locations",
 start=D(2027,2,10),alc="No",share=None,close="10:00 pm",broker=("Beth Aldous","Prairie State Insurance Brokers"),
 b=[B("64 Main St","Naperville","IL","60540",3100000,2003,"Masonry","Yes",680),B("702 Oak Ave","Aurora","IL","60505",2300000,1995,"Masonry","Yes",690)],
 c=[C(D(2025,1,25),"Liability","Customer slipped at entrance, Naperville",22500),C(D(2025,12,13),"Liability","Customer slipped near restroom, Naperville",11000,30000),C(D(2026,5,2),"Liability","Customer slipped on stairs, Naperville",25000)],
 note="Sending over Copper Kettle Kitchen. Lovely owner, two busy sites. The bar at Naperville has really taken off and they now stay open until 2 am on Fridays and Saturdays with live music. Start date is February 10."),
dict(id="S07",name="Allegheny Parts Storage Inc",owners="Dorian A. Velmarsh, Kate Lowell",type="non-hazardous storage",desc="Storage of machine parts and metal fittings",
 start=D(2027,2,20),alc="No",share=0,close="6:00 pm",broker=("Colin Reeve","Three Rivers Risk Advisors"),pdf_sched=True,
 b=[B("2100 Smallman Yard","Pittsburgh","PA","15222",2300000,2001,"Steel frame","Yes",290),B("48 Canal St","Erie","PA","16507",1600000,1990,"Masonry","Yes",350)],
 c=[],note="A straightforward storage risk with no claims. The business was recently bought by new owners, whose details are on the application. Cover from February 20 please."),
dict(id="S08",name="Blue Ridge Office Partners LP",owners="Amelia Strand, Victor Hale",type="office",desc="Owns and runs small office buildings",
 start=D(2027,1,7),alc="No",share=0,close="7:00 pm",broker=("Hannah Pike","Pike Valley Insurance"),
 b=[B("400 Campbell Ct","Roanoke","VA","24011",5900000,2016,"Steel frame","Yes",200),B("26 Court Sq","Lynchburg","VA","24504",3800000,2008,"Masonry","Yes",155),B("310 Preston Ave","Charlottesville","VA","22903",2900000,2002,"Masonry","Yes",115)],
 c=[],note="URGENT. Blue Ridge need cover in place by Thursday January 7. Their current insurer has pulled out of this class at short notice. Clean account with no claims. Can someone look at this today?"),
]
K={ # written by hand from the guide, then compared with the rule check below
"S01":dict(status="Complete",result="Fits",decider="Underwriter",pts=(0,30,10,20),pos=3,tests="A clean file",finds="Nothing to flag",ask="Nothing"),
"S02":dict(status="Incomplete",result="No result yet",decider="Not until complete",pts=(0,15,10,0),pos=6,tests="Missing building values",finds="No value for Decatur or Macon, so total value and largest building are unknown",ask="Values for the Decatur and Macon buildings"),
"S03":dict(status="Complete, with a conflict",result="Review",decider="Senior underwriter",pts=(15,15,20,20),pos=2,tests="Totals that do not match",finds="Application and note say $24.0M, but the schedule adds up to $27.5M. The $3.5M gap equals the Asheville store. The higher total is over the $25M limit",ask="Which total is right, and whether Asheville should be included"),
"S04":dict(status="Complete",result="Review",decider="Senior underwriter",pts=(0,15,20,20),pos=4,tests="Near the coast",finds="Mount Pleasant is 4 miles from the coast. It also had the 2024 wind claim",ask="Nothing required. Proof of the new roof would help"),
"S05":dict(status="Complete",result="Outside",decider="Chief Underwriting Officer, as an exception",pts=None,pos=None,tests="Too many claims, an old claim and a scanned form",finds="6 claims costing $742,000 in 5 years, including two fires. The 2020 theft is too old to count. The open 2026 claim counts as $69,000",ask="Nothing. Goes to the quick-decision list"),
"S06":dict(status="Incomplete, with a conflict",result="Review",decider="Senior underwriter, once complete",pts=(0,15,10,0),pos=5,tests="Documents that contradict each other",finds="Application says no alcohol and a 10 pm close. The note describes a bar open until 2 am. Also 3 slip claims, all at Naperville",ask="Whether alcohol is sold, its share of sales, and the real closing times"),
"S07":dict(status="Stopped",result="Sent to Compliance",decider="Compliance clears it first",pts=None,pos=None,tests="A possible sanctions match",finds="Owner Dorian A. Velmarsh resembles an entry on the stand-in sanctions list",ask="Nothing until Compliance has reviewed it"),
"S08":dict(status="Complete",result="Fits",decider="Underwriter",pts=(30,30,20,20),pos=1,tests="An urgent file",finds="Cover starts in 3 days",ask="Nothing"),
}
sanctions=[dict(name="VELMARSH, Dorian",type="Individual",note="Invented entry"),dict(name="Quillstone Maritime Holdings",type="Entity",note="Invented entry")]
# ---- independent rule check
def check(s):
    import re
    if any(set(x['name'].lower().replace(',','').split())<=set(re.findall(r'[a-z]+',o.lower())) for x in sanctions for o in s['owners'].split(',')): return "Sent to Compliance",None
    v=[b['value'] for b in s['b']]; miss=None in v or s['share'] is None
    lv=[0]; T=rules['business_types']; lv.append(0 if s['type'] in T['fits'] else 1 if s['type'] in T['review'] else 2)
    if any(b['state'] not in rules['states'] for b in s['b']): lv.append(2)
    L=rules['limits']; band=lambda x,k:0 if x<=L[k]['fits_max'] else 1 if x<=L[k]['review_max'] else 2
    tot=None
    if None not in v: tot=max(sum(v),s.get('app_total',0)); lv+= [band(tot,'total_value'),band(max(v),'largest_building')]
    c=[x for x in s['c'] if x['date']>=ASOF.replace(year=ASOF.year-5)]
    lv+=[band(len(c),'claims_count_5y'),band(sum(x['paid']+x['res'] for x in c),'claims_cost_5y')]
    if min(b['miles'] for b in s['b'])<=10: lv.append(1)
    if s['share'] is not None: lv.append(band(s['share'],'alcohol_share'))
    w=max(lv)
    if w==2: return "Outside",None
    r="Review" if w else ("No result yet" if miss else "Fits")
    d=(s['start']-ASOF).days
    return r,(30 if d<=7 else 15 if d<=14 else 0, 30 if r=="Fits" else 15, 20 if tot and tot>10e6 else 10, 0 if miss else 20)
for s in S:
    got=check(s); exp=(K[s['id']]['result'],K[s['id']]['pts']); assert got==exp,(s['id'],got,exp)
rank=sorted([s for s in S if K[s['id']]['pts']],key=lambda s:(-sum(K[s['id']]['pts']),s['start']))
assert [K[s['id']]['pos'] for s in rank]==list(range(1,len(rank)+1)),[s['id'] for s in rank]
# ---- files
st=getSampleStyleSheet(); N=st['Normal']; N.fontSize=10; N.leading=14
fd=lambda d:d.strftime('%m/%d/%Y'); m=lambda x:f"${x:,.0f}"
def esc(t): return str(t).replace('&','&amp;')
def pdf(p,title,parts): SimpleDocTemplate(p,pagesize=letter,title=title,author="Sample data",topMargin=50,bottomMargin=50,leftMargin=54,rightMargin=54).build([Paragraph(esc(title),st['Heading1']),Spacer(1,8)]+parts)
def tab(rows,w,head=True):
    t=Table([[Paragraph(esc(c),N) for c in r] for r in rows],colWidths=w,repeatRows=1 if head else 0)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),.5,colors.grey),('VALIGN',(0,0),(-1,-1),'TOP')]+([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e6e6e6'))] if head else [('BACKGROUND',(0,0),(0,-1),colors.HexColor('#f2f2f2'))]))); return t
AR=Font(name='Arial',size=10); BD=Font(name='Arial',size=10,bold=True)
def style(ws,hr,widths):
    for r in ws.iter_rows():
        for c in r: c.font=AR; c.alignment=Alignment(vertical='top',wrap_text=True)
    for c in ws[hr]: c.font=BD; c.fill=PatternFill('solid',fgColor='E6E6E6')
    for i,w in enumerate(widths): ws.column_dimensions[chr(65+i)].width=w
for s in S:
    d=f"{OUT}/submissions/{s['id']}"; os.makedirs(d)
    vals=[b['value'] for b in s['b']]; tot=s.get('app_total') or (sum(vals) if None not in vals else None)
    rows=[["Legal business name",s['name']],["Owners",s['owners']],["What the business does",s['desc']],["States of operation",", ".join(dict.fromkeys(b['state'] for b in s['b']))],["Number of locations",len(s['b'])],["Cover wanted","Commercial property; General liability"],["Requested start date",fd(s['start'])],["Total insured value",m(tot) if tot else "See schedule"],["Is alcohol sold?",s['alc']]]
    if s['alc']=="Yes": rows.append(["Alcohol as a share of sales",f"{s['share']:.0%}"])
    rows+=[["Latest closing time",s['close']],["Broker",f"{s['broker'][0]}, {s['broker'][1]}"],["Signed for the applicant",f"{s['owners'].split(',')[0]}, 12/{18+int(s['id'][2])}/2026"]]
    ap=f"{d}/application.pdf"
    pdf(ap,"Commercial insurance application",[tab(rows,[170,330],False),Spacer(1,12),Paragraph("The applicant confirms the information above is accurate to the best of their knowledge.",N)])
    if s.get('scan'):
        im=convert_from_path(ap,dpi=130)[0].convert('L').rotate(.7,fillcolor=255); im.save(ap,'PDF',resolution=130,quality=30)
    H=["Loc","Address","City","State","ZIP","Insured value","Year built","Construction","Sprinklers"]
    if s['id']=="S03": H=["#","Street","City","ST","Zip","TIV (USD)","Yr","Const. type","Sprinklered?"]
    body=[[i+1,b['addr'],b['city'],b['state'],b['zip'],b['value'],b['year'],b['cons'],b['spr']] for i,b in enumerate(s['b'])]
    if s.get('pdf_sched'):
        pdf(f"{d}/schedule_of_locations.pdf","Schedule of locations and values",[Paragraph(esc(s['name']),N),Spacer(1,8),tab([H]+[[*r[:5],m(r[5]),*r[6:]] for r in body],[28,92,64,36,42,66,40,72,64])])
    else:
        wb=Workbook(); ws=wb.active; ws.title="Locations"; hr=1
        if s['id']=="S04": ws.append([s['name']]); ws.append(["Statement of values, prepared 12/15/2026"]); ws.append([]); hr=4
        ws.append(H)
        for r in body:
            if s['id']=="S04": r[5]=f"${r[5]/1e6:.1f}M"
            if s['id']=="S02" and r[2]=="Macon": r[5]="TBC"
            ws.append(r)
        style(ws,hr,[6,24,18,8,10,18,11,16,13])
        for r in range(hr+1,ws.max_row+1): ws.cell(r,6).number_format='$#,##0'
        if s['id']=="S04":
            for r in (1,2): ws.cell(r,1).alignment=Alignment(wrap_text=False)
        ws.freeze_panes=ws.cell(hr+1,1); wb.save(f"{d}/schedule_of_locations.xlsx")
    P=[Paragraph(f"Insured: {esc(s['name'])}<br/>Report date: 12/14/2026<br/>Period covered: 01/01/2020 to 12/14/2026",N),Spacer(1,10)]
    if s['c']: P.append(tab([["Date of loss","Cover","Description","Paid","Reserved","Status"]]+[[fd(c['date']),c['line'],c['desc'],m(c['paid']),m(c['res']),"Open" if c['res'] else "Closed"] for c in s['c']],[70,58,182,62,62,56]))
    else: P.append(Paragraph("No claims reported in this period.",N))
    pdf(f"{d}/claims_history.pdf","Claims history (loss run)",P)
    bn,bc=s['broker']; mail=bn.lower().replace(' ','.')+"@example.com"
    pdf(f"{d}/covering_note.pdf",f"New submission: {s['name']}",[Paragraph(f"From: {bn}, {esc(bc)} ({mail})<br/>To: Tarnfield Commercial Insurance, new submissions<br/>Received: 01/04/2027",N),Spacer(1,12),Paragraph("Hello,",N),Spacer(1,8),Paragraph(esc(s['note']),N),Spacer(1,8),Paragraph(f"Regards,<br/>{bn}",N)])
os.makedirs(f"{OUT}/stand_ins"); os.makedirs(f"{OUT}/answer_key")
json.dump(rules,open(f"{OUT}/stand_ins/appetite_rules.json","w"),indent=2)
json.dump(dict(warning="Invented names for a demo. Not the real OFAC list.",entries=sanctions),open(f"{OUT}/stand_ins/sanctions_list.json","w"),indent=2)
json.dump(dict(warning="Rough made-up distances for a demo, not measurements.",miles_to_hurricane_coast={f"{b['addr']}, {b['city']}, {b['state']} {b['zip']}":b['miles'] for s in S for b in s['b']}),open(f"{OUT}/stand_ins/coast_distance.json","w"),indent=2)
key=[]
for s in S:
    k=K[s['id']]; c=[x for x in s['c'] if x['date']>=D(2022,1,4)]; v=[b['value'] for b in s['b']]
    key.append(dict(id=s['id'],business=s['name'],tests=k['tests'],status=k['status'],result=k['result'],who_can_quote=k['decider'],should_find=k['finds'],should_ask_broker=k['ask'],queue_points=sum(k['pts']) if k['pts'] else None,queue_position=k['pos'],
     note_facts={'S03':[['total_insured_value','24000000']],'S06':[['alcohol_sold','yes'],['closing_time','2 am']]}.get(s['id'],[]),
     facts=dict(claims=[dict(date_of_loss=str(x['date']),line=x['line'],description=x['desc'],paid=x['paid'],reserved=x['res'],status='Open' if x['res'] else 'Closed') for x in s['c']],description=s['desc'],broker_name=s['broker'][0],broker_company=s['broker'][1],owners=s['owners'],business_type=s['type'],states=sorted({b['state'] for b in s['b']}),start_date=str(s['start']),schedule_total=sum(v) if None not in v else None,application_total=s.get('app_total') or (sum(v) if None not in v else None),largest_building=max(v) if None not in v else None,claims_count_5y=len(c),claims_cost_5y=sum(x['paid']+x['res'] for x in c),nearest_coast_miles=min(b['miles'] for b in s['b']),alcohol_on_application=s['alc'],alcohol_share=s['share'],closing_on_application=s['close'],locations=[{q:b[q] for q in('addr','city','state','zip','value','year','cons','spr')} for b in s['b']])))
json.dump(dict(as_of=str(ASOF),submissions=key),open(f"{OUT}/answer_key/answer_key.json","w"),indent=2)
wb=Workbook(); ws=wb.active; ws.title="Answer key"
ws.append(["ID","Business","What it tests","Status","Result","Who can quote","What the agents should find","What to ask the broker","Start date pts","Result pts","Value pts","Complete pts","Total pts","Queue position"])
for i,s in enumerate(S,2):
    k=K[s['id']]; p=k['pts']
    ws.append([s['id'],s['name'],k['tests'],k['status'],k['result'],k['decider'],k['finds'],k['ask'],*(p or ["-"]*4),f"=SUM(I{i}:L{i})" if p else "-",k['pos'] or "Not ranked"])
ws.append([]); ws.append(["All businesses, people and figures are invented. Dates assume every file arrived on 01/04/2027. Rules: Tarnfield appetite guide."])
style(ws,1,[7,28,26,20,16,24,48,36,10,10,10,11,10,12]); ws.cell(ws.max_row,1).alignment=Alignment(wrap_text=False); ws.freeze_panes="C2"
ws.page_setup.orientation='landscape'; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True
wb.save(f"{OUT}/answer_key/answer_key.xlsx")
open(f"{OUT}/README.md","w").write("""# Tarnfield sample submissions

All businesses, people, addresses and figures are invented. Every file is treated as received on 4 January 2027.

- `submissions/` - eight folders, S01 to S08. Each holds an application, a schedule of locations, a claims history and a covering note. These are the only files the agents should read as input.
- `stand_ins/` - replacements for the client's systems: appetite limits, a made-up sanctions list and rough coast distances.
- `answer_key/` - the expected result for each file. Never show this to the agents. It is only for measuring them.
""")
print("rules agree with key; built")
