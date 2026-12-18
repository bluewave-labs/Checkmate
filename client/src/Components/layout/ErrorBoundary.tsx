import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { RenderErrorFallback } from "@/Components/design-elements/Fallback";
import { logger } from "@/Utils/logger";

interface ErrorBoundaryProps {
	resetKey?: string;
	children: ReactNode;
}

interface ErrorBoundaryState {
	hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
	state: ErrorBoundaryState = { hasError: false };

	static getDerivedStateFromError(): ErrorBoundaryState {
		return { hasError: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		logger.error("Render error", error, { componentStack: info.componentStack });
	}

	componentDidUpdate(prevProps: ErrorBoundaryProps) {
		if (!this.state.hasError) return;
		if (prevProps.resetKey === this.props.resetKey) return;
		this.setState({ hasError: false });
	}

	render() {
		if (this.state.hasError) return <RenderErrorFallback />;
		return this.props.children;
	}
}
