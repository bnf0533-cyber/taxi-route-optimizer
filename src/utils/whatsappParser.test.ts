import { describe, expect, it } from 'vitest';
import { parseWhatsAppAddressList } from './whatsappParser';

describe('parseWhatsAppAddressList', () => {
  it('parses numbered Hebrew WhatsApp lists with passenger names and phones', () => {
    const input = `
רשימת פיזור:
1. דיזנגוף 100 תל אביב - דני כהן (050-1234567)
2) 📍 רוטשילד 45, ת"א - שרה
- משה לוי - בן יהודה 12 הרצליה 054-7654321
• אבן גבירול 70 תל אביב (קומה 3)
`;

    const result = parseWhatsAppAddressList(input);
    expect(result).toHaveLength(4);

    expect(result[0]).toMatchObject({
      query: 'דיזנגוף 100 תל אביב',
      passengerName: 'דני כהן',
      phone: '050-1234567',
    });

    expect(result[1]).toMatchObject({
      query: 'רוטשילד 45, ת"א',
      passengerName: 'שרה',
    });

    expect(result[2]).toMatchObject({
      query: 'בן יהודה 12 הרצליה',
      passengerName: 'משה לוי',
      phone: '054-7654321',
    });

    expect(result[3]).toMatchObject({
      query: 'אבן גבירול 70 תל אביב',
      note: 'קומה 3',
    });
  });

  it('ignores empty lines and header-only lines', () => {
    const result = parseWhatsAppAddressList('\n\nכתובות:\n  \nהרצל 15 ראשון לציון\n');
    expect(result).toHaveLength(1);
    expect(result[0].query).toBe('הרצל 15 ראשון לציון');
  });
});
