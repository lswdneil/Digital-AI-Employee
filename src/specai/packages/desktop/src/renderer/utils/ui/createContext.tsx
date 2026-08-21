/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { FunctionComponent, PropsWithChildren } from 'react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

type FN<P> = FunctionComponent<PropsWithChildren<P>>;

type F2D<T> = T | ((data: T) => T);

export const createContext = <T extends any>(value: T): [() => T, FN<{ value: T }>, () => (value: F2D<T>) => void] => {
  const Context = React.createContext<{
    value: T;
    setValue: (value: F2D<T>) => void;
  }>({
    value,
    setValue() {
      console.warn('');
    },
  });

  const useContext = () => {
    return React.useContext(Context).value;
  };

  const useUpdateContext = () => {
    return React.useContext(Context).setValue;
  };

  const DefaultValue = value;
  const ContextComponent: FN<{ value: T }> = (props) => {
    const [value, setValue] = useState(props.value || JSON.parse(JSON.stringify(DefaultValue)));
    const isFirst = useRef(true);
    useEffect(() => {
      if (isFirst.current) return;
      setValue(props.value);
      isFirst.current = false;
    }, [props.value]);

    // setValue supports both direct values and updater functions (like setState).
    // The function identity MUST be stable across renders: consumers use it in
    // effect dependency arrays (e.g. useMessageLstCache's update), and an
    // unstable setter re-fires those effects on every provider render — which
    // re-fetches and re-sets state, producing an infinite fetch loop.
    const setValueFn = useCallback((next: F2D<T>) => {
      setValue((prev: T) => (typeof next === 'function' ? (next as (data: T) => T)(prev) : next));
    }, []);

    return <Context.Provider value={{ value, setValue: setValueFn }}>{props.children}</Context.Provider>;
  };

  return [useContext, ContextComponent, useUpdateContext];
};

export default createContext;
