import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DynamicForm } from './DynamicForm.jsx';

describe('DynamicForm', () => {
  const fields = [
    {
      name: 'notes',
      label: 'ملاحظات',
      type: 'text',
      required: false,
      maxLength: 100,
    },
    {
      name: 'quantity',
      label: 'العدد',
      type: 'number',
      required: true,
      min: 1,
      max: 5,
    },
    {
      name: 'agree',
      label: 'أوافق',
      type: 'checkbox',
      required: true,
    },
    {
      name: 'date',
      label: 'التاريخ',
      type: 'date',
      required: false,
    },
    {
      name: 'kind',
      label: 'النوع',
      type: 'select',
      required: true,
      options: ['أول', 'ثان'],
    },
  ];

  it('renders all supported field types', () => {
    render(
      <DynamicForm
        fields={fields}
        values={{
          notes: '',
          quantity: '',
          agree: false,
          date: '',
          kind: '',
        }}
        errors={{}}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('ملاحظات')).toHaveAttribute('maxlength', '100');
    expect(screen.getByLabelText('العدد')).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByLabelText('أوافق')).toBeInTheDocument();
    expect(screen.getByLabelText('التاريخ')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('النوع')).toBeInTheDocument();
  });

  it('passes the changed checkbox boolean to onChange', () => {
    const onChange = vi.fn();

    render(
      <DynamicForm
        fields={[fields[2]]}
        values={{ agree: false }}
        errors={{}}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByLabelText('أوافق'));

    expect(onChange).toHaveBeenCalledWith('agree', true);
  });

  it('shows a validation error for a field', () => {
    render(
      <DynamicForm
        fields={[fields[0]]}
        values={{ notes: '' }}
        errors={{ notes: 'النص غير صحيح' }}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('النص غير صحيح');
  });
});
