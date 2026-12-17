export function singaporeWhatsAppNumber(value) {
  const compact = String(value ?? '').trim().replace(/[\s()-]/g, '');
  const match = /^(?:\+?65)?([3689][0-9]{7})$/.exec(compact);
  return match ? '65' + match[1] : '';
}

export function enquiryWhatsAppLink(lead, companyName) {
  if (lead.masked || !lead.whatsapp_ok || lead.purged_at) return '';
  const number = singaporeWhatsAppNumber(lead.phone);
  if (!number) return '';
  const opening = 'Hi, this is ' + companyName + '. Thanks for your enquiry on Layered. Can we go through your project here?';
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(opening);
}
