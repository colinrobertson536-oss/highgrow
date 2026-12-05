import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyContext } from "@/lib/crm.functions";
import { LeadForm, type LeadFormPrefill } from "@/components/app/LeadForm";

type LeadFormContextValue = {
  openLeadForm: (prefill?: LeadFormPrefill) => void;
};

const LeadFormContext = createContext<LeadFormContextValue>({
  openLeadForm: () => {},
});

export function LeadFormProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<LeadFormPrefill | undefined>(undefined);
  const fetchContext = useServerFn(getMyContext);
  const { data: context } = useQuery({
    queryKey: ["my-context"],
    queryFn: () => fetchContext(),
    staleTime: 60_000,
  });
  const orgId = context?.currentOrgId ?? null;

  return (
    <LeadFormContext.Provider
      value={{
        openLeadForm: (p) => {
          setPrefill(p);
          setOpen(true);
        },
      }}
    >
      {children}
      <LeadForm open={open} onOpenChange={setOpen} orgId={orgId} prefill={prefill} />
    </LeadFormContext.Provider>
  );
}

export function useLeadForm() {
  return useContext(LeadFormContext);
}
