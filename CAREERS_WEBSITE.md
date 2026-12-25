# Company website ko HR Suite careers se jodna

Har company apni website par khuli jobs dikha sakti hai. Website se aayi application seedha
Recruitment → Applied mein aati hai aur HR/Admin ko notification milta hai.

## Ek baar ka setup
1. HR Suite (backend aur frontend dono) HTTPS par deploy karein. `localhost` se public website connect nahi ho sakti.
2. Company Admin/HR se login karke Hiring → Job openings kholein.
3. "Add to your website" dabayein aur "Copy code" karein. Code mein aapki company ka ID pehle se hota hai.
4. Website ke careers page mein, jahan jobs dikhani hain, woh code paste karke website dobara deploy karein.

## Netlify par Megvica
`pages/careers/careers.html` mein purani job list aur form hata kar wahan yeh lagayein:

    <div id="hr-careers"></div>
    <script src="https://AAPKA-HR-SUITE-DOMAIN/careers-widget.js" data-company="MEGVICA-KA-ID" async></script>

`AAPKA-HR-SUITE-DOMAIN` aur `MEGVICA-KA-ID` "Copy code" wale text se aayenge.

Department cards: jis element par `data-team="Engineering"` hai, woh us team ki jobs filter karta hai aur
uske `.dept-card__count` mein open jobs ki ginti aati hai. Job banate waqt **Team / department** mein wahi naam likhein.

Optional settings (script tag par):
- `data-accent="#1d4ed8"` button ka rang
- `data-title="Open roles"` heading (`data-title=""` se heading hat jaati hai)
- `data-general="off"` general application band

## Roz ka kaam
- Nayi job: New job → Publish. Website par turant aa jaati hai (page refresh par).
- Band karna: Close job. Website se hat jaati hai, applicants record mein rehte hain.
- Bina website wali company is link ka use kare: `https://AAPKA-HR-SUITE-DOMAIN/apply?company=ID`

## Dhyan dein
- Resume: PDF/DOC/DOCX, 2 MB tak. File MongoDB (`resumes` collection) mein save hoti hai, backup mein shamil rakhein.
- Website par Content-Security-Policy lagi ho to HR Suite domain ko `script-src` aur `connect-src` mein allow karein,
  aur `style-src` mein `'unsafe-inline'` chahiye.
- Vercel par Deployment Protection wala preview URL bahar se nahi khulta. Production domain use karein.
