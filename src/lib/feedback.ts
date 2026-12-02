import Swal from "sweetalert2";
import { toast } from "sonner";

export { toast };

export async function confirmarAccion(options: {
  title: string;
  text?: string;
  html?: string;
  confirmText?: string;
  cancelText?: string;
  icon?: "warning" | "question" | "info";
  danger?: boolean;
}): Promise<boolean> {
  const result = await Swal.fire({
    title: options.title,
    text: options.text,
    html: options.html,
    icon: options.icon ?? "question",
    showCancelButton: true,
    confirmButtonText: options.confirmText ?? "Confirmar",
    cancelButtonText: options.cancelText ?? "Cancelar",
    confirmButtonColor: options.danger ? "#dc2626" : "#2f4364",
    cancelButtonColor: "#64748b",
  });

  return result.isConfirmed;
}
