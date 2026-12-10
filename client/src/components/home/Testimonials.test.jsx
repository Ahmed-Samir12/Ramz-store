import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TESTIMONIALS } from '../../lib/testimonials.js';
import { Testimonials } from './Testimonials.jsx';

describe('Testimonials', () => {
  it('ships with no reviews: nothing is made up', () => {
    expect(TESTIMONIALS).toEqual([]);
    expect(Object.isFrozen(TESTIMONIALS)).toBe(true);
  });

  it('renders real reviews with the name, the service and a rating only when one was given', () => {
    render(
      <Testimonials
        items={[
          { id: '1', name: 'سارة م.', text: 'خدمة واضحة.', service: 'تسجيل', rating: 4 },
          { id: '2', name: 'خالد ع.', text: 'سريع.' },
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'آراء العملاء' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('خدمة واضحة.');
    expect(items[0]).toHaveTextContent('التقييم 4 من 5');
    expect(items[0]).toHaveTextContent('تسجيل');
    expect(items[1]).not.toHaveTextContent('التقييم');
    expect(screen.queryByText('لا توجد آراء منشورة بعد')).not.toBeInTheDocument();
  });
});
