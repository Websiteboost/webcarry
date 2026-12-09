import { useState, useCallback, useEffect } from 'react';
import type { Region, Service, ServiceComponent } from '../../../types';
import toast from 'react-hot-toast';
import { registerPaidOrder } from '../../../lib/orders/client';
import { isValidEmail } from '../../../lib/orders/validation';

export interface PayPalSuccessContext {
  serviceId: string;
  region: Region;
  description: string;
  discountCode: string | null;
  customerEmail: string;
  estimatedHours: number;
}

export interface PayPalSuccessTexts {
  success: string;
  orderFailed: string;
  orderId: string;
  orderReference: string;
  amount: string;
}

function getInitialBarValues(service: Service): { min: number; max: number } | null {
  const bp = service.barPrice;
  if (!bp) return null;
  if (bp.mode === 'breakpoints' && bp.breakpoints && bp.breakpoints.length > 0) {
    return {
      min: bp.defaultRange?.start ?? bp.breakpoints[0].initValue,
      max: bp.defaultRange?.end ?? bp.breakpoints[bp.breakpoints.length - 1].finalValue,
    };
  }
  return {
    min: bp.defaultRange?.start ?? bp.initValue,
    max: bp.defaultRange?.end ?? bp.finalValue,
  };
}

export function usePaymentState(service: Service | null) {
  const [selectedRegion, setSelectedRegion] = useState<Region>('US');
  const [selectedPrice, setSelectedPrice] = useState<number | null>(null);
  const [customPrice, setCustomPrice] = useState<string>('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'paypal' | 'card' | null>(null);
  const [barMinValue, setBarMinValue] = useState<number | null>(null);
  const [barMaxValue, setBarMaxValue] = useState<number | null>(null);
  const [additionalValues, setAdditionalValues] = useState<number[]>([]);
  const [boxValues, setBoxValues] = useState<number[]>([]);
  const [selectorValues, setSelectorValues] = useState<Record<string, number>>({});
  const [showPayPalButton, setShowPayPalButton] = useState(false);
  const [customerEmail, setCustomerEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [boxtitleSelected, setBoxtitleSelected] = useState<Record<string, boolean>>({});
  const [selectorSelected, setSelectorSelected] = useState<Record<string, boolean>>({});
  const [showValidation, setShowValidation] = useState(false);
  const [tabGroupSelected, setTabGroupSelected] = useState<Record<string, number>>({});
  const [selectGroupSelected, setSelectGroupSelected] = useState<Record<string, number>>({});

  // Reset all state when service changes
  useEffect(() => {
    if (!service) return;
    setSelectedPrice(null);
    setCustomPrice('');
    const barInit = getInitialBarValues(service);
    setBarMinValue(barInit?.min ?? null);
    setBarMaxValue(barInit?.max ?? null);
    setAdditionalValues([]);
    setBoxValues([]);
    setSelectorValues({});
    setBoxtitleSelected({});
    setSelectorSelected({});
    setShowValidation(false);
    setAcceptedTerms(false);
    setSelectedPaymentMethod(null);
    setShowPayPalButton(false);
    setTabGroupSelected({});

    // Pre-select first option in every select-group so children render immediately
    const defaults: Record<string, number> = {};
    const collectSelectGroups = (components: ServiceComponent[]) => {
      for (const c of components) {
        if (c.type === 'select-group') defaults[c.id] = 0;
        else if (c.type === 'group') collectSelectGroups(c.children ?? []);
      }
    };
    if (service.components) collectSelectGroups(service.components);
    setSelectGroupSelected(defaults);
  }, [service?.id]);

  // --- Handlers ---

  const handleBarValueChange = useCallback((min: number, max: number) => {
    setBarMinValue(min);
    setBarMaxValue(max);
  }, []);

  const handleAdditionalServicesChange = useCallback((values: number[]) => {
    setAdditionalValues(values);
  }, []);

  const handleBoxPriceChange = useCallback((values: number[]) => {
    setBoxValues(values);
  }, []);

  const handleSelectorChange = useCallback((selectorId: string, value: number) => {
    setSelectorValues(prev => ({ ...prev, [selectorId]: value }));
  }, []);

  const handleBoxTitleChange = useCallback((componentId: string, hasSelection: boolean) => {
    setBoxtitleSelected(prev => ({ ...prev, [componentId]: hasSelection }));
  }, []);

  const handleSelectorSelectionChange = useCallback((selectorId: string, hasSelection: boolean) => {
    setSelectorSelected(prev => ({ ...prev, [selectorId]: hasSelection }));
  }, []);

  const handleCustomPriceChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (value === '' || /^\d+$/.test(value)) {
      setCustomPrice(value);
      setSelectedPrice(null);
    }
  }, []);

  const handlePresetPriceSelect = useCallback((price: number | string) => {
    const n = typeof price === 'string' ? parseFloat(price) : Number(price);
    setSelectedPrice(isNaN(n) ? 0 : n);
    setCustomPrice('');
  }, []);

  const handleTabGroupChange = useCallback((componentId: string, tabIndex: number) => {
    setTabGroupSelected(prev => ({ ...prev, [componentId]: tabIndex }));
  }, []);

  const handleSelectGroupChange = useCallback((componentId: string, optionIndex: number) => {
    setSelectGroupSelected(prev => ({ ...prev, [componentId]: optionIndex }));
  }, []);

  // --- Validation ---

  const isComponentSatisfied = useCallback((component: ServiceComponent): boolean => {
    if (component.type === 'group') {
      return (component.children ?? []).every(child => isComponentSatisfied(child));
    }
    if (component.type === 'tab-group') {
      const activeTab = tabGroupSelected[component.id] ?? 0;
      const activeChildren = (component.data?.tabs?.[activeTab]?.children ?? []) as ServiceComponent[];
      return activeChildren.every(child => !child.required || isComponentSatisfied(child));
    }
    if (component.type === 'select-group') {
      const selectedOpt = selectGroupSelected[component.id] ?? -1;
      if (component.required && selectedOpt < 0) return false;
      if (selectedOpt < 0) return true;
      const activeChildren = (component.data?.options?.[selectedOpt]?.children ?? []) as ServiceComponent[];
      return activeChildren.every(child => !child.required || isComponentSatisfied(child));
    }
    if (!component.required) return true;
    switch (component.type) {
      case 'bar': return barMinValue !== null && barMaxValue !== null;
      case 'box': return boxValues.length > 0;
      case 'custom': return customPrice !== '' || selectedPrice !== null;
      case 'selectors': {
        if (!service?.selectors) return false;
        const count = Object.keys(service.selectors).length;
        for (let i = 0; i < count; i++) {
          if (!selectorSelected[`${service.id}-selector-${i}`]) return false;
        }
        return count > 0;
      }
      case 'additional': return additionalValues.length > 0;
      case 'boxtitle': return !!boxtitleSelected[component.id];
      case 'labeltitle': return true;
      default: return true;
    }
  }, [service, barMinValue, barMaxValue, boxValues, customPrice, selectedPrice, selectorSelected, additionalValues, boxtitleSelected, tabGroupSelected, selectGroupSelected]);

  const areAllRequiredSatisfied = useCallback((): boolean => {
    if (!service?.components) return true;
    const check = (c: ServiceComponent): boolean => isComponentSatisfied(c);
    return service.components.every(c => check(c));
  }, [service, isComponentSatisfied]);

  // --- Payment handlers ---

  const handlePayPalSuccess = useCallback(async (details: any, context: PayPalSuccessContext, texts: PayPalSuccessTexts) => {
    setShowPayPalButton(false);
    const paypalOrderId = String(details?.id ?? '');
    const amount = details?.purchase_units?.[0]?.payments?.captures?.[0]?.amount ?? details?.purchase_units?.[0]?.amount;
    const summary = `${texts.orderId}: ${paypalOrderId}\n${texts.amount}: $${amount?.value} ${amount?.currency_code}`;

    // El pago ya está cobrado: registrar la orden en el backend (el servidor verifica con PayPal)
    const registered = await registerPaidOrder({ ...context, paypalOrderId });
    if (registered.ok) {
      const ref = registered.value.reference ? `\n${texts.orderReference}: ${registered.value.reference}` : '';
      toast.success(`${texts.success}\n${summary}${ref}`, { duration: 8000 });
    } else {
      // No se le dice que el pago falló: el cobro sí se hizo
      toast.error(`${texts.orderFailed}\n${summary}`, { duration: 20000 });
    }
  }, []);

  const handlePayPalError = useCallback((error: any) => {
    console.error('PayPal error:', error);
    alert('Payment failed. Please try again.');
    setShowPayPalButton(false);
  }, []);

  const handlePayPalCancel = useCallback(() => {
    setShowPayPalButton(false);
  }, []);

  const handlePayment = useCallback(() => {
    if (!acceptedTerms || !selectedPaymentMethod) {
      alert('Please accept the policies and select a payment method');
      return;
    }
    if (!isValidEmail(customerEmail)) {
      setEmailTouched(true);
      return;
    }
    if (!areAllRequiredSatisfied()) {
      setShowValidation(true);
      return;
    }
    if (selectedPaymentMethod === 'card') {
      alert('Card payment coming soon');
    } else if (selectedPaymentMethod === 'paypal') {
      setShowPayPalButton(true);
    }
  }, [acceptedTerms, selectedPaymentMethod, areAllRequiredSatisfied, customerEmail]);

  return {
    selectedRegion, setSelectedRegion,
    selectedPrice, customPrice,
    barMinValue, barMaxValue,
    additionalValues, boxValues, selectorValues,
    acceptedTerms, setAcceptedTerms,
    selectedPaymentMethod, setSelectedPaymentMethod,
    showPayPalButton,
    customerEmail, setCustomerEmail, emailTouched, setEmailTouched,
    boxtitleSelected, selectorSelected,
    showValidation,
    tabGroupSelected, selectGroupSelected,
    isComponentSatisfied, areAllRequiredSatisfied,
    handleBarValueChange, handleAdditionalServicesChange,
    handleBoxPriceChange, handleSelectorChange,
    handleBoxTitleChange, handleSelectorSelectionChange,
    handleCustomPriceChange, handlePresetPriceSelect,
    handleTabGroupChange, handleSelectGroupChange,
    handlePayment, handlePayPalSuccess, handlePayPalError, handlePayPalCancel,
  };
}
